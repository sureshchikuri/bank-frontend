import Decimal from "decimal.js";
import { useAuth, type Session } from "../context/session";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Alert } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { api, cache } from "../api/client";
import { useAccounts, useOperation } from "../hooks/data";
import { Modal } from "../components/Common";
import { money } from "../types";

// LedgerService.Receipt contains only the generated transaction ID.
// Reject unsafe JSON numbers rather than displaying a rounded reference.
const ledgerReceipt = z.strictObject({ transactionId: z.int().positive() });
const recoveryPath = "/transactions/transfer-recovery";
const recoveryRecord = z.strictObject({
  key: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  sourceAccountId: z.int().positive(),
  destinationAccountNumber: z.string().regex(/^[0-9]{12}$/),
  amount: z.string().regex(/^\d{1,17}\.\d{2}$/).refine(x => /[1-9]/.test(x)),
});
type Recovery = z.infer<typeof recoveryRecord>;

const schema = z.object({
  source: z.string().min(1, "Select an account"),
  receiver: z.string().regex(/^[0-9]{12}$/, "Enter a 12-digit account number"),
  amount: z
    .string()
    .regex(/^0*\d{1,17}(?:\.\d{1,2})?$/,
      "Use up to 17 digits before the decimal and up to 2 after it")
    .refine((x) => /[1-9]/.test(x), "Amount must be positive"),
  description: z.string().max(140),
});
type Payment = z.infer<typeof schema>;
// Keep unresolved transfers across route changes, scoped to the login object.
function paymentFor(review: Payment) {
  return {
    sourceAccountId: Number(review.source),
    amount: new Decimal(review.amount).toFixed(2),
    destinationAccountNumber: review.receiver,
  };
}
type Attempt = { key: string; sending: boolean; uncertain: boolean };
function createTracker() {
  const entries = new Map<string, Attempt>();
  const listeners = new Set<() => void>();
  return {
    read: (id: string) => entries.get(id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(id: string, entry?: Attempt) {
      if (entry) entries.set(id, entry);
      else entries.delete(id);
      listeners.forEach((listener) => listener());
    },
  };
}
const pending = new WeakMap<Session, ReturnType<typeof createTracker>>();

function trackerFor(user: Session | null) {
  if (!user) return createTracker();
  let tracker = pending.get(user);
  if (!tracker) {
    tracker = createTracker();
    pending.set(user, tracker);
  }
  return tracker;
}

export function TransferPage() {
  const { user } = useAuth();
  const activeSession = useRef<Session | null | undefined>(user);
  useEffect(() => {
    activeSession.current = user;
    return () => { activeSession.current = undefined; };
  }, [user]);
  const [local] = useState(createTracker);
  const tracker = user ? trackerFor(user) : local;
  const [waiting, setWaiting] = useState(false);
  const [checked, acknowledge] = useState(false);
  const [lookupState, setLookupState] = useState<"unchecked" | "absent" | "unavailable">("unchecked");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [receiptKey, setReceiptKey] = useState("");
  const [closing, setClosing] = useState(false);
  const recoveries = useQuery({
    queryKey: [recoveryPath, user?.email],
    enabled: !!user,
    queryFn: async () => z.array(recoveryRecord).parse((await api.get(recoveryPath)).data),
  });
  const a = useAccounts(),
    op = useOperation(),
    [review, set] = useState<Payment>(),
    [receipt, show] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Payment>({ resolver: zodResolver(schema) });
  const destination = a.data?.find((x) => x.accountNumber === review?.receiver);
  const payment = review && paymentFor(review);
  const identity = JSON.stringify(payment);
  const attempt = useSyncExternalStore(tracker.subscribe, () => tracker.read(identity));
  const blocked = waiting || op.busy || attempt?.sending || (attempt?.uncertain && (lookupState !== "absent" || !checked));

  async function confirm() {
    if (!payment || blocked || tracker.read(identity) !== attempt) return;
    const key = attempt?.key ?? crypto.randomUUID();
    acknowledge(false);
    setLookupState("unchecked");
    setRecoveryMessage("");
    tracker.update(identity, { key, sending: true, uncertain: !!attempt?.uncertain });
    let prepared: Recovery;
    try {
      const response = await api.post(recoveryPath, payment, { headers: { "Idempotency-Key": key } });
      prepared = recoveryRecord.parse(response.data);
      if (prepared.sourceAccountId !== payment.sourceAccountId ||
          prepared.destinationAccountNumber !== payment.destinationAccountNumber ||
          prepared.amount !== payment.amount) throw new Error("Recovery mismatch");
    } catch {
      // No money is sent when the registration response is missing or malformed.
      tracker.update(identity, { key, sending: false, uncertain: true });
      setRecoveryMessage("Recovery registration could not be confirmed. No transfer was sent by this request. Check recovery before trying again.");
      void cache.invalidateQueries({ queryKey: [recoveryPath] });
      return;
    }
    if (activeSession.current !== user) {
      tracker.update(identity, { key: prepared.key, sending: false, uncertain: true });
      return;
    }
    if (prepared.key !== key) {
      // Another session already prepared this payment. Never send automatically.
      tracker.update(identity, { key: prepared.key, sending: false, uncertain: true });
      setRecoveryMessage("A previous transfer was found. Check its status before retrying.");
      void cache.invalidateQueries({ queryKey: [recoveryPath] });
      return;
    }
    void cache.invalidateQueries({ queryKey: [recoveryPath] });
    let uncertain = true;
    const r = await op.send(
      "/transactions/transfer-by-number", payment, "post", key,
      (error) => {
        const status = error instanceof Error ? error.cause : undefined;
        uncertain = ![400, 401, 403, 404, 422, 423].includes(Number(status));
      },
    );
    const result = ledgerReceipt.safeParse(r);
    if (!result.success) {
      tracker.update(identity, {
        key, sending: false, uncertain: uncertain || !!attempt?.uncertain,
      });
      return;
    }
    tracker.update(identity);
    show(String(result.data.transactionId));
    setReceiptKey(key);
    reset();
    set(undefined);
  }
  async function checkStatus() {
    if (!payment || !attempt?.uncertain || attempt.sending || waiting || op.busy ||
        tracker.read(identity) !== attempt) return;
    acknowledge(false);
    setLookupState("unchecked");
    tracker.update(identity, { ...attempt, sending: true });
    try {
      const response = await api.request({
        url: "/transactions/transfer-status", method: "post", data: payment,
        headers: { "Idempotency-Key": attempt.key },
      });
      const result = ledgerReceipt.safeParse(response.data);
      if (!result.success) throw new Error("Invalid receipt");
      tracker.update(identity);
      show(String(result.data.transactionId));
      setReceiptKey(attempt.key);
      reset();
      set(undefined);
      void cache.invalidateQueries();
    } catch (error) {
      tracker.update(identity, { ...attempt, sending: false });
      setLookupState(error instanceof Error && error.cause === 404 ? "absent" : "unavailable");
    }
  }
  function recover(item: Recovery) {
    if (op.busy || attempt?.sending || closing) return;
    const v = { source: String(item.sourceAccountId), receiver: item.destinationAccountNumber,
      amount: item.amount, description: "" };
    const id = JSON.stringify(paymentFor(v));
    const prior = tracker.read(id);
    if (!prior?.sending) tracker.update(id, { key: item.key, sending: false, uncertain: true });
    acknowledge(false);
    setLookupState("unchecked");
    setRecoveryMessage("");
    setWaiting(!!prior?.sending);
    reset(v);
    set(v);
  }

  async function cancelRecovery() {
    if (!payment || !attempt?.uncertain || attempt.sending || waiting || op.busy ||
        tracker.read(identity) !== attempt) return;
    tracker.update(identity, { ...attempt, sending: true });
    try {
      const response = await api.post(recoveryPath + "/cancel", {}, { headers: { "Idempotency-Key": attempt.key } });
      if (response.status !== 204) throw new Error("Cancellation not confirmed");
      tracker.update(identity);
      set(undefined);
      reset();
      setRecoveryMessage("Transfer cancelled. This recovery key can no longer settle.");
      void cache.invalidateQueries({ queryKey: [recoveryPath] });
    } catch {
      tracker.update(identity, { ...attempt, sending: false });
      acknowledge(false);
      setRecoveryMessage("Cancellation not confirmed. Check the transfer status; do not start another payment.");
    }
  }

  async function acknowledgeReceipt() {
    if (closing || !receiptKey) return;
    setClosing(true);
    try {
      const response = await api.post(recoveryPath + "/acknowledge", {}, { headers: { "Idempotency-Key": receiptKey } });
      if (response.status !== 204) throw new Error("Acknowledgement not confirmed");
      setReceiptKey("");
      void cache.invalidateQueries({ queryKey: [recoveryPath] });
    } catch {
      setRecoveryMessage("Receipt acknowledgement unavailable. The recovery record remains available.");
    } finally {
      setClosing(false);
    }
  }
  return (
    <section>
      <p>
        Send to a 12-digit account at this bank. Other banks are not supported.
      </p>
      {receipt && (
        <Alert severity="success"><span>Transfer complete · {receipt}</span>
          {receiptKey && <Button type="button" disabled={closing} onClick={() => void acknowledgeReceipt()}>
            Acknowledge receipt
          </Button>}
        </Alert>
      )}
      {recoveryMessage && !review && <Alert severity="info">{recoveryMessage}</Alert>}
      {user && recoveries.isError && <Alert severity="warning">
        Recovery records unavailable. New transfers require successful recovery registration.
      </Alert>}
      {!!recoveries.data?.length && (
        <section aria-label="Saved transfer recoveries">
          <h2>Unacknowledged transfers</h2>
          <p>Check or cancel a previous payment before starting it again. Nothing is sent automatically.</p>
          {recoveries.data.map(item => (
            <p key={item.key}>
              {money(item.amount)} · To ••••{item.destinationAccountNumber.slice(-4)}{" "}
              <Button type="button" disabled={closing || op.busy || !!attempt?.sending || !!review}
                onClick={() => recover(item)}>Review saved transfer</Button>
            </p>
          ))}
        </section>
      )}
      <form
        onSubmit={handleSubmit((v) => {
          show("");
          setReceiptKey("");
          setRecoveryMessage("");
          acknowledge(false);
          setLookupState("unchecked");
          setWaiting(!!tracker.read(JSON.stringify(paymentFor(v)))?.sending);
          set(v);
        })}
      >
        <label>
          From account
          <select {...register("source")}>
            <option value="">Choose account</option>
            {a.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.accountNumber}
              </option>
            ))}
          </select>
        </label>
        <label>
          To account number
          <input inputMode="numeric" maxLength={12} {...register("receiver")} />
        </label>
        <label>
          Amount (INR)
          <input inputMode="decimal" {...register("amount")} />
        </label>
        <label>
          Description (optional) · review only
          <input {...register("description")} />
        </label>
        {Object.values(errors).map((e) => (
          <span role="alert" key={e.message}>
            {e.message}
          </span>
        ))}
        <Button variant="contained" type="submit" disabled={closing || op.busy || !!attempt?.sending || !!review}>
          Review transfer
        </Button>
      </form>
      {review && payment && (
        <Modal title="Confirm transfer" close={() => { if (!attempt?.sending) set(undefined); }}>
          <h2>{money(payment.amount)}</h2>From{" "}
          {a.data?.find((x) => x.id === Number(review.source))?.accountNumber}
          <p>To {review.receiver}</p>
          {review.description}
          {recoveryMessage && <Alert severity="info">{recoveryMessage}</Alert>}
          {destination?.id === Number(review.source) ? (
            <Alert severity="warning">
              Choose a different destination account.
            </Alert>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              {!destination && (
                <>
                  <Alert severity="warning">
                    This account is outside your own accounts. Verify the number
                    with the recipient before sending.
                  </Alert>
                  <label>
                    Re-enter beneficiary account number
                    <input
                      required
                      autoComplete="off"
                      inputMode="numeric"
                      pattern={review.receiver}
                      title="Account numbers must match"
                      maxLength={12}
                    />
                  </label>
                </>
              )}
              {attempt?.sending ? (
                <Alert severity="info">Transfer request in progress. Please wait.</Alert>
              ) : waiting ? (
                <Alert severity="warning">
                  The earlier request ended. Close this review and check your statement
                  before starting another transfer.
                </Alert>
              ) : attempt?.uncertain && (
                <Alert severity="warning">
                  Transfer status unknown. Check your statement before retrying.
                  If you see a debit or are unsure, contact the bank.
                  <Button type="button" onClick={() => void checkStatus()}>
                    Check transfer status
                  </Button>
                  <Button type="button" onClick={() => void cancelRecovery()}>
                    Cancel if not settled
                  </Button>
                  {lookupState === "absent" && (
                    <p role="status">No confirmed receipt available. This does not mean
                      the transfer failed. Check your statement before retrying.</p>
                  )}
                  {lookupState === "unavailable" && <p role="status">Status service unavailable. Retry the status check, not the payment.</p>}
                  {lookupState === "absent" && <label>
                    <input type="checkbox" checked={checked}
                      onChange={(e) => acknowledge(e.target.checked)} />
                    I checked my statement and found no debit
                  </label>}
                </Alert>
              )}
              <Button type="submit" disabled={!!blocked}>
                Send money
              </Button>
            </form>
          )}
        </Modal>
      )}
    </section>
  );
}
