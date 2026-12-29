import { useState } from "react";
import { Button } from "@mui/material";
import { Modal, Status, Table } from "../components/Common";
import { useOperation } from "../hooks/data";
import { useProducts } from "../hooks/products";
import { money, type Row } from "../types";
import { notify } from "../api/client";
import { Cash } from "./Accounts";

const fields: Record<string, string> = {
  customers: "id fullName kycStatus",
  accounts: "id ending type status",
  loans: "id type principal tenureMonths annualRate emi",
  cheques: "id number status",
};
const labels: Record<string, string> = {
  VERIFIED: "Approve KYC",
  REJECTED: "Reject KYC",
  approve: "Approve loan",
  reject: "Reject loan",
  FROZEN: "Freeze",
  ACTIVE: "Unfreeze",
  CLOSED: "Close account",
  present: "Present cheque",
  clear: "Clear cheque",
  bounce: "Bounce cheque",
};
export function AdminPage({ kind }: { kind: string }) {
  const [filter, setFilter] = useState("FROZEN");
  const [decision, select] = useState<{ row: Row; choice: string }>();
  const [amount, setAmount] = useState("");
  const op = useOperation();
  const accounts = kind === "accounts";
  const q = useProducts(
    "/admin/" + kind + "/pending" + (accounts ? "?status=" + filter : ""),
  );
  const rows = q.data?.pages.flat() || [];
  const actions: Record<string, string[]> = {
    customers: ["VERIFIED", "REJECTED"],
    loans: ["approve", "reject"],
    accounts: [filter === "ACTIVE" ? "FROZEN" : "ACTIVE", "CLOSED"],
    cheques: ["clear", "bounce"],
  };
  function close() {
    if (!op.busy) {
      select(undefined);
      setAmount("");
    }
  }
  async function submit() {
    if (!decision) return;
    const {
      row: { id },
      choice,
    } = decision;
    const path = "/admin/" + kind + "/" + id;
    const result =
      kind === "accounts"
        ? await op.send(path + "/status", { status: choice }, "patch")
        : kind === "customers"
          ? await op.send(path + "/kyc", { decision: choice })
          : await op.send(
              (kind === "cheques" ? "/cheques/" + id : path) + "/" + choice,
              choice === "clear" ? { amount } : {},
            );
    if (result) {
      select(undefined);
      setAmount("");
      notify(labels[choice] + " completed for #" + id);
    }
  }
  return (
    <section>
      {accounts && (
        <>
          <Cash />
          <label>
            Account status
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="FROZEN">Frozen</option>
              <option value="ACTIVE">Active</option>
            </select>
          </label>
        </>
      )}
      {kind === "customers" && (
        <p>Verify the supporting documents before making a KYC decision.</p>
      )}
      {kind === "loans" && (
        <p>
          Annual rates are percentages. EMI is estimated using the current
          approved policy. Approval requires a valid quote.
        </p>
      )}
      {kind === "cheques" && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              select({
                choice: "present",
                row: { id: String(new FormData(e.currentTarget).get("id")) },
              });
            }}
          >
            <label>
              Received cheque ID
              <input name="id" required pattern="[1-9][0-9]*" />
            </label>
            <Button type="submit">Present cheque</Button>
          </form>
          <h2>Awaiting clearance</h2>
        </>
      )}
      <Button disabled={q.isFetching} onClick={() => q.refetch()}>
        Refresh
      </Button>
      <Status query={q} />
      {q.isSuccess && (
        <Table
          rows={rows}
          fields={fields[kind]}
          action={(row) =>
            actions[kind].map((choice) => (
              <Button
                key={choice}
                disabled={
                  op.busy ||
                  q.isFetching ||
                  (choice === "approve" && row.emi == null)
                }
                onClick={() => select({ row, choice })}
              >
                {labels[choice]}
              </Button>
            ))
          }
        />
      )}
      {q.hasNextPage && (
        <Button disabled={q.isFetching} onClick={() => q.fetchNextPage()}>
          Load more
        </Button>
      )}
      {decision && (
        <Modal
          title={labels[decision.choice] + " · #" + decision.row.id}
          close={close}
        >
          {decision.choice !== "present" && (
            <Table rows={[decision.row]} fields={fields[kind]} />
          )}
          {decision.choice === "CLOSED" && (
            <p>Closing this account is permanent. Its balance must be zero.</p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {decision.choice === "clear" && (
              <>
                <label>
                  Cheque amount in INR
                  <input
                    required
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    pattern="[0-9]+([.][0-9]{1,2})?"
                  />
                </label>
                {Number(amount) > 0 && <strong>{money(amount)}</strong>}
              </>
            )}
            <Button
              variant="contained"
              type="submit"
              disabled={
                op.busy ||
                (decision.choice === "clear" && !(Number(amount) > 0))
              }
            >
              Confirm
            </Button>
          </form>
        </Modal>
      )}
    </section>
  );
}
