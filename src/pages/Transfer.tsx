import Decimal from "decimal.js";
import { useAuth, type Session } from "../context/session";
import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Alert } from "@mui/material";
import { useAccounts, useOperation } from "../hooks/data";
import { Modal } from "../components/Common";
import { money } from "../types";

const schema = z.object({
  source: z.string().min(1, "Select an account"),
  receiver: z.string().regex(/^[0-9]{12}$/, "Enter a 12-digit account number"),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/)
    .refine((x) => Number(x) > 0, "Amount must be positive"),
  description: z.string().max(140),
});
type Payment = z.infer<typeof schema>;
// Keep unresolved transfers across route changes, scoped to the login object.
const pending = new WeakMap<Session, Map<string, string>>();

export function TransferPage() {
  const { user } = useAuth();
  const [localKeys] = useState(() => new Map<string, string>());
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
  async function confirm() {
    if (!review || op.busy) return;
    const payment = {
      sourceAccountId: Number(review.source),
      amount: new Decimal(review.amount).toFixed(2),
      destinationAccountNumber: review.receiver,
    };
    const keys = user ? pending.get(user) ?? new Map<string, string>() : localKeys;
    if (user) pending.set(user, keys);
    const identity = JSON.stringify(payment);
    const key = keys.get(identity) ?? crypto.randomUUID();
    keys.set(identity, key);
    const r = await op.send("/transactions/transfer-by-number", payment, "post", key);
    if (r) {
      if (keys.get(identity) === key) keys.delete(identity);
      show(
        String(
          r.referenceNumber ||
            r.transactionId ||
            r.id ||
            "Check statement for reference",
        ),
      );
      reset();
      set(undefined);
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
        <Button variant="contained" type="submit" disabled={op.busy}>
          Review transfer
        </Button>
      </form>
      {review && (
        <Modal title="Confirm transfer" close={() => set(undefined)}>
          <h2>{money(review.amount)}</h2>From{" "}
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
              <Button type="submit" disabled={op.busy}>
                Send money
              </Button>
            </form>
          )}
        </Modal>
      )}
    </section>
  );
}
