import { values, range } from "../types/format";
import { useState } from "react";
import { Button } from "@mui/material";
import { api, extra, get, notify } from "../api/client";
import { useAccounts } from "../hooks/data";
import { Source } from "../components/Common";

import { useAuth } from "../context/session";
import { type Statement } from "./Accounts";
export { AdminPage } from "./AdminPage";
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
