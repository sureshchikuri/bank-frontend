import Decimal from "decimal.js";
import { useAuth, type Session } from "../context/session";
import { useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Alert } from "@mui/material";
import { api, cache } from "../api/client";
import { useAccounts, useOperation } from "../hooks/data";
import { Modal } from "../components/Common";
import { money } from "../types";

// LedgerService.Receipt contains only the generated transaction ID.
// Reject unsafe JSON numbers rather than displaying a rounded reference.
const ledgerReceipt = z.strictObject({ transactionId: z.int().positive() });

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
  const [local] = useState(createTracker);
  const tracker = user ? trackerFor(user) : local;
  const [waiting, setWaiting] = useState(false);
  const [checked, acknowledge] = useState(false);
  const [lookupUnavailable, setLookupUnavailable] = useState(false);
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
  const blocked = waiting || op.busy || attempt?.sending || (attempt?.uncertain && !checked);

  async function confirm() {
    if (!payment || blocked || tracker.read(identity) !== attempt) return;
    const key = attempt?.key ?? crypto.randomUUID();
    acknowledge(false);
    setLookupUnavailable(false);
    tracker.update(identity, { key, sending: true, uncertain: !!attempt?.uncertain });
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
    reset();
    set(undefined);
  }
  async function checkStatus() {
    if (!payment || !attempt?.uncertain || attempt.sending || waiting || op.busy ||
        tracker.read(identity) !== attempt) return;
    acknowledge(false);
    setLookupUnavailable(false);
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
      reset();
      set(undefined);
      void cache.invalidateQueries();
    } catch {
      tracker.update(identity, { ...attempt, sending: false });
      setLookupUnavailable(true);
    }
  }
  return (
    <section>
      <p>
        Send to a 12-digit account at this bank. Other banks are not supported.
      </p>
      {receipt && (
        <Alert severity="success">Transfer complete · {receipt}</Alert>
      )}
      <form
        onSubmit={handleSubmit((v) => {
          show("");
          acknowledge(false);
          setLookupUnavailable(false);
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
        <Button variant="contained" type="submit" disabled={op.busy || !!attempt?.sending}>
          Review transfer
        </Button>
      </form>
      {review && payment && (
        <Modal title="Confirm transfer" close={() => { if (!attempt?.sending) set(undefined); }}>
          <h2>{money(payment.amount)}</h2>From{" "}
          {a.data?.find((x) => x.id === Number(review.source))?.accountNumber}
          <p>To {review.receiver}</p>
          {review.description}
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
                  {lookupUnavailable && (
                    <p role="status">No confirmed receipt available. This does not mean
                      the transfer failed. Check your statement before retrying.</p>
                  )}
                  <label>
                    <input type="checkbox" checked={checked}
                      onChange={(e) => acknowledge(e.target.checked)} />
                    I checked my statement and found no debit
                  </label>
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
