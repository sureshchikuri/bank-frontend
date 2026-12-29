import { useState } from "react";
import { Alert, Button, Chip, Tab, Tabs } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { get } from "../api/client";
import type { Row } from "../types";
import { OperationsPanel } from "./OperationalMetrics";
import { ReconciliationPanel } from "./Reconciliation";
import { OperationalAlerts } from "./OperationalAlerts";

const views = {
  transactions: {
    label: "Ledger transactions",
    path: "/admin/monitoring/transactions",
    fields: ["id", "createdAt", "postingCount", "debitTotal", "netAmount", "status"],
  },
  accounts: {
    label: "Account reconciliation",
    path: "/admin/monitoring/accounts",
    fields: ["id", "accountStatus", "recordedBalance", "ledgerBalance", "difference", "status"],
  },
  audit: {
    label: "Audit history",
    path: "/admin/audit-events",
    fields: ["id", "actorUserId", "action", "resourceType", "resourceId", "occurredAt"],
  },
  fraud: {
    label: "Fraud alerts",
    path: "/admin/fraud-alerts",
    fields: ["id", "transactionId", "accountId", "rule", "amount", "status"],
  },
} as const;
type View = keyof typeof views;
const moneyFields = new Set(["debitTotal", "netAmount", "recordedBalance", "ledgerBalance", "difference", "amount"]);
function label(field: string) {
  return field.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()) + (moneyFields.has(field) ? " (INR)" : "");
}

function MonitorTable({ kind }: { kind: View }) {
  const view = views[kind];
  const [cursors, setCursors] = useState([0]);
  const [limit, setLimit] = useState(50);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const afterId = cursors[cursors.length - 1];
  const params = { ...filters, afterId, limit };
  const q = useQuery({
    queryKey: [view.path, params],
    queryFn: ({ signal }) => get<Row[]>(view.path, params, signal),
    gcTime: 0,
  });
  const rows = q.isSuccess ? q.data : [];
  const last = rows.at(-1)?.id;
  const next = typeof last === "number" && Number.isSafeInteger(last) && last > afterId && rows.length === limit;
  const reconciliation = kind === "transactions" || kind === "accounts";
  return (
    <div role="tabpanel" aria-label={view.label}>
      {kind === "audit" && (
        <form onSubmit={(event) => {
          event.preventDefault();
          setCursors([0]);
          setFilters({ ...(actor ? { actor } : {}), ...(action ? { action } : {}) });
        }}>
          <label>Actor user ID<input value={actor} onChange={(event) => setActor(event.target.value)}
            pattern="[1-9][0-9]{0,15}" inputMode="numeric" /></label>
          <label>Action code<input value={action} onChange={(event) => setAction(event.target.value.toUpperCase())}
            pattern="[A-Z_]{1,40}" maxLength={40} placeholder="LEDGER_POSTED" /></label>
          <Button type="submit" variant="outlined">Apply filters</Button>
          <Button onClick={() => { setActor(""); setAction(""); setFilters({}); setCursors([0]); }}>Clear filters</Button>
        </form>
      )}
      {kind === "fraud" && (
        <label>Review status
          <select value={filters.status || ""} onChange={(event) => {
            setFilters(event.target.value ? { status: event.target.value } : {});
            setCursors([0]);
          }}>
            <option value="">All statuses</option><option value="OPEN">Open</option>
            <option value="ESCALATED">Escalated</option><option value="DISMISSED">Dismissed</option>
          </select>
        </label>
      )}
      {reconciliation && <p>Compare the recorded ledger entries for this page. Results are not a bank-wide or point-in-time audit.</p>}
      <div className="monitor-toolbar">
        <Button onClick={() => void q.refetch()} disabled={q.isFetching}>Refresh page</Button>
        <label>Rows per page
          <select value={limit} onChange={(event) => {
            setLimit(Number(event.target.value));
            setCursors([0]);
          }}>
            <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
          </select>
        </label>
        <span>Page {cursors.length}</span>
      </div>
      {q.isLoading && <p role="status">Loading records…</p>}
      {q.isError && <Alert severity="error">Could not load monitoring records. Confirm this feature is enabled on the bank server and try again.</Alert>}
      {q.isSuccess && <>
        {reconciliation && rows.length > 0 && <Alert severity={rows.some((r) => r.status === "DISCREPANCY") ? "warning" : "info"}>
          {rows.filter((r) => r.status === "DISCREPANCY").length} discrepancies in {rows.length} records on this page.
        </Alert>}
        {rows.length === 0 ? <p>No records found.</p> : <div className="scroll">
          <table>
            <thead><tr>{view.fields.map((field) => <th key={field} scope="col">{label(field)}</th>)}</tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id}>{view.fields.map((field) => (
              <td key={field}>{field === "status" ? <Chip size="small" label={row[field]}
                color={row[field] === "DISCREPANCY" || row[field] === "ESCALATED" ? "error" : row[field] === "MATCHED" ? "success" : row[field] === "OPEN" ? "warning" : "default"} />
                : row[field] ?? "—"}</td>
            ))}</tr>)}</tbody>
          </table>
        </div>}
      </>}
      <div className="monitor-toolbar">
        <Button disabled={cursors.length === 1 || q.isFetching} onClick={() => setCursors((values) => values.slice(0, -1))}>Previous page</Button>
        <Button disabled={!next || q.isFetching} onClick={() => {
          if (next) setCursors((values) => [...values, last]);
        }}>Next page</Button>
      </div>
    </div>
  );
}

export function MonitoringPage() {
  const [view, setView] = useState<View | "operations" | "reconciliation" | "alerts">("transactions");
  return <section>
    <Tabs value={view} onChange={(_, value: View | "operations") => setView(value)} variant="scrollable" scrollButtons="auto" aria-label="Monitoring views">
      {(Object.keys(views) as View[]).map((key) => <Tab key={key} value={key} label={views[key].label} />)}
      <Tab value="operations" label="Operational metrics" />
      <Tab value="reconciliation" label="Reconciliation runs" />
      <Tab value="alerts" label="Operational alerts" />
    </Tabs>
    {view === "operations" ? <OperationsPanel /> : view === "reconciliation" ? <ReconciliationPanel /> : view === "alerts" ? <OperationalAlerts /> : <MonitorTable key={view} kind={view} />}
  </section>;
}
