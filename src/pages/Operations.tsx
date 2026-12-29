import { values, range } from "../types/format";
import { useEffect, useRef, useState } from "react";
import { Button } from "@mui/material";
import { api, extra, notify } from "../api/client";
import { useAccounts } from "../hooks/data";
import { Source } from "../components/Common";

import { useAuth } from "../context/session";
import { statementPages, type Statement } from "../statement";
export { AdminPage } from "./AdminPage";
export function ReportsPage() {
  const user = useAuth().user,
    active = useRef<AbortController | null>(null),
    admin = user?.admin,
    a = useAccounts(!admin),
    [busy, set] = useState(false);
  useEffect(() => {
    return () => {
      active.current?.abort();
    };
  }, [user]);
  return (
    <section>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (active.current) return;
          const controller = new AbortController();
          active.current = controller;
          const { signal } = controller;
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
                    signal,
                  },
                );
                const lines = (await part.data.text()).trimEnd().split(/\r?\n/);
                signal.throwIfAborted();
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
                    signal,
                })
              ).data;
            } else {
              const [y, m] = date.split("-").map(Number),
                dates = range(
                  date + "-01",
                  date + "-" + new Date(Date.UTC(y, m, 0)).getUTCDate(),
                );
              let expected: number | undefined;
              const lines = ["Date,Reference,Amount"];
              for (let page = 0; ; page++) {
                const { data: r } = await api.get<Statement>(
                  "/accounts/" + accountId + "/statement",
                  { params: { ...dates, page, size: 50 }, signal },
                );
                signal.throwIfAborted();
                const pages = statementPages(r, page);
                if (pages === null || (expected !== undefined && pages !== expected))
                  throw Error("Statement pagination changed");
                expected = pages;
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
                if (page + 1 >= pages) break;
              }
              blob = new Blob([lines.join("\r\n")], { type: "text/csv" });
            }
            signal.throwIfAborted();
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = "transactions-" + date + ".csv";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          } catch {
            if (!signal.aborted) notify("Could not export transactions");
          } finally {
            if (active.current === controller) {
              active.current = null;
              set(false);
            }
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
        {busy && (
          <Button type="button" onClick={() => active.current?.abort()}>
            Cancel export
          </Button>
        )}
      </form>
    </section>
  );
}
