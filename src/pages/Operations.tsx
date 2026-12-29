import { values, range } from "../types/format";
import { useState } from "react";
import { Button } from "@mui/material";
import { api, extra, get, notify } from "../api/client";
import { useData, useOperation, useAccounts } from "../hooks/data";
import { Table, Source, Status } from "../components/Common";
import type { Row } from "../types";
import { useAuth } from "../context/session";
import { Cash, type Statement } from "./Accounts";
export function AdminPage({ kind }: { kind: string }) {
  const [manual, set] = useState<Row[]>([]),
    op = useOperation();
  const q = useData<Row[]>(extra ? "/admin/" + kind + "/pending" : "");
  const options: Record<string, string[]> = {
    customers: ["VERIFIED", "REJECTED"],
    loans: ["approve", "reject"],
    accounts: ["FROZEN", "ACTIVE", "CLOSED"],
    cheques: ["present", "clear", "bounce"],
  };
  async function act(id: string | number, choice: string) {
    const amount = choice === "clear" ? prompt("Cheque amount in INR") : null;
    if (choice === "clear" && (!amount || !(Number(amount) > 0))) return;
    if (!confirm(choice + " · " + kind + " #" + id + "?")) return;
    const path = "/admin/" + kind + "/" + id;
    const r =
      kind === "accounts"
        ? await op.send(path + "/status", { status: choice }, "patch")
        : kind === "customers"
          ? await op.send(path + "/kyc", { decision: choice })
          : await op.send(
              (kind === "cheques" ? "/cheques/" + id : path) + "/" + choice,
              amount ? { amount } : {},
            );
    if (r) {
      set([]);
      notify("Action completed");
    }
  }
  return (
    <section>
      {kind === "accounts" && <Cash />}
      {!extra && (
        <>
          <p>
            Pending lists are unavailable. Verify the record in the bank system
            before acting by ID.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set([values(e.currentTarget)]);
            }}
          >
            <label>
              Record ID
              <input name="id" required pattern="[1-9][0-9]*" />
            </label>
            <Button type="submit">Select record</Button>
          </form>
        </>
      )}
      <Status query={q} />
      <Table
        rows={q.data || manual}
        fields={
          !extra
            ? "id"
            : kind === "customers"
              ? "id fullName kycStatus"
              : kind === "loans"
                ? "id principal tenureMonths emi"
                : "id status"
        }
        action={(r) =>
          options[kind].map((c) => (
            <Button disabled={op.busy} key={c} onClick={() => act(r.id, c)}>
              {c}
            </Button>
          ))
        }
      />
    </section>
  );
}
export function ReportsPage() {
  const admin = useAuth().user?.admin,
    a = useAccounts(!admin),
    [busy, set] = useState(false);
  return (
    <section>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          set(true);
          const { accountId, date } = values(e.currentTarget);
          try {
            let blob: Blob;
            if (admin) {
              const chunks: string[] = [];
              let afterId = "0";
              for (;;) {
                const part = await api.get<Blob>(
                  "/admin/reports/TRANSACTIONS",
                  {
                    params: { from: date, to: date, afterId, limit: 500 },
                    responseType: "blob",
                  },
                );
                const lines = (await part.data.text()).trimEnd().split(/\r?\n/);
                if (afterId === "0") chunks.push(lines[0]);
                chunks.push(...lines.slice(1));
                if (lines.length <= 500) break;
                const next = lines.at(-1)?.match(/^"?(\d+)"?,/)?.[1];
                if (!next || next === afterId) throw Error("Invalid cursor");
                afterId = next;
              }
              blob = new Blob([chunks.join("\r\n")], { type: "text/csv" });
            } else if (extra) {
              blob = (
                await api.get("/accounts/" + accountId + "/statement.csv", {
                  params: { month: date },
                  responseType: "blob",
                })
              ).data;
            } else {
              const [y, m] = date.split("-").map(Number),
                dates = range(
                  date + "-01",
                  date + "-" + new Date(Date.UTC(y, m, 0)).getUTCDate(),
                );
              const lines = ["Date,Reference,Amount"];
              for (let page = 0; ; page++) {
                const r = await get<Statement>(
                  "/accounts/" + accountId + "/statement",
                  { ...dates, page, size: 50 },
                );
                for (const row of r.content)
                  lines.push(
                    [row.createdAt, row.transactionId, row.amount]
                      .map(
                        (x) =>
                          '"' +
                          String(x ?? "")
                            .replace(/^[=+@]/, "'$&")
                            .replaceAll('"', '""') +
                          '"',
                      )
                      .join(","),
                  );
                if (page + 1 >= r.totalPages || !r.content.length) break;
              }
              blob = new Blob([lines.join("\r\n")], { type: "text/csv" });
            }
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = "transactions-" + date + ".csv";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          } catch {
            notify("Could not export transactions");
          } finally {
            set(false);
          }
        }}
      >
        {admin ? <p>Daily ledger export</p> : <Source accounts={a.data} />}
        <label>
          Report period
          <input required type={admin ? "date" : "month"} name="date" />
        </label>
        <Button disabled={busy} type="submit">
          Download CSV
        </Button>
      </form>
    </section>
  );
}
