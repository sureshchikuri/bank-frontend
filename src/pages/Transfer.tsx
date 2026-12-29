import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Alert } from "@mui/material";
import { useAccounts, useOperation } from "../hooks/data";
import { Modal } from "../components/Common";
import { money } from "../types";
import { extra } from "../api/client";
const schema = z.object({
  source: z.string().min(1, "Select an account"),
  receiver: z.string().regex(/^[0-9]+$/, "Enter the receiver account number"),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/)
    .refine((x) => Number(x) > 0, "Amount must be positive"),
  description: z.string().max(140),
});
type Payment = z.infer<typeof schema>;
export function TransferPage() {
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
    if (!review) return;
    const r = await op.send("/transactions/transfer", {
      sourceAccountId: Number(review.source),
      amount: review.amount,
      ...(extra
        ? {
            destinationAccountNumber: review.receiver,
            description: review.description,
          }
        : { destinationAccountId: destination?.id }),
    });
    if (r) {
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
          <input {...register("receiver")} />
        </label>
        <label>
          Amount (INR)
          <input inputMode="decimal" {...register("amount")} />
        </label>
        <label>
          Description (optional){!extra && " · review only"}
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
          {!destination && !extra ? (
            <Alert severity="warning">
              The server requires an account ID. Only your own account numbers
              can be resolved.
            </Alert>
          ) : (
            <Button
              disabled={op.busy || destination?.id === Number(review.source)}
              onClick={confirm}
            >
              Send money
            </Button>
          )}
        </Modal>
      )}
    </section>
  );
}
