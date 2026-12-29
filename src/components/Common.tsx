import { Button, Chip, Dialog, DialogTitle, Alert } from "@mui/material";
import type { ReactNode } from "react";
import { money, type Account, type Row } from "../types";
export function Table({
  rows,
  fields,
  action,
}: {
  rows: Row[];
  fields: string;
  action?: (r: Row) => ReactNode;
}) {
  const keys = fields.split(" ");
  if (!rows.length) return <p>No records found.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>
                {k.replace(/[A-Z]/g, (l) => " " + l.toLowerCase())}
              </th>
            ))}
            {action && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k}>
                  {r[k] == null ? (
                    "—"
                  ) : k === "status" ? (
                    <Chip
                      size="small"
                      color={
                        r[k] === "BOUNCED"
                          ? "error"
                          : r[k] === "CLEARED"
                            ? "success"
                            : "warning"
                      }
                      label={r[k]}
                    />
                  ) : [
                      "amount",
                      "emi",
                      "principal",
                      "balance",
                      "interest",
                      "payoutAmount",
                    ].includes(k) ? (
                    money(r[k])
                  ) : (
                    r[k]
                  )}
                </td>
              ))}
              {action && <td>{action(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onClose={close} fullWidth maxWidth="xs">
      <DialogTitle>{title}</DialogTitle>
      <section>
        {children}
        <Button onClick={close}>Cancel</Button>
      </section>
    </Dialog>
  );
}
export function Source({
  accounts,
  name = "accountId",
}: {
  accounts?: Account[];
  name?: string;
}) {
  return (
    <label>
      From account
      <select name={name} required defaultValue="">
        <option value="">Select account</option>
        {accounts?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.accountNumber} · {money(a.balance)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Status({
  query,
}: {
  query: { isLoading: boolean; isError: boolean };
}) {
  return query.isLoading ? (
    <p>Loading…</p>
  ) : query.isError ? (
    <Alert severity="error">Could not load records.</Alert>
  ) : null;
}
export const Unavailable = () => (
  <Alert severity="info">
    This action requires an API extension on the bank server.
  </Alert>
);
