import { useEffect, useState } from "react";
import { Alert, Button } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { get } from "../api/client";

const count = z.number().int().nonnegative();
const duration = z.number().nonnegative().nullable();
const signalLabels = {
  TRANSFER_LATENCY: "Slow transfer submissions",
  LOOKUP_LATENCY: "Slow status lookups",
  POOL_PRESSURE: "Database pool pressure",
  POOL_UNAVAILABLE: "Pool metrics unavailable",
  ACQUISITION_TIMEOUT: "Database connection timeout",
  QUOTA_STORE_ERROR: "Quota store error",
  SAMPLE_FAILURE: "Performance sample unavailable",
};
const signals = z.array(z.enum(["TRANSFER_LATENCY","LOOKUP_LATENCY","POOL_PRESSURE","POOL_UNAVAILABLE",
  "ACQUISITION_TIMEOUT","QUOTA_STORE_ERROR","SAMPLE_FAILURE"])).max(7);
const fleetSchema = z.object({
  coverage: z.object({ recent: count, minimum: count }).nullish(),
  available: z.boolean(),
  truncated: z.boolean(),
  instances: z.array(z.object({
    instanceId: z.string().uuid(),
    ageSeconds: count,
    stale: z.boolean(),
    transitions: count,
    active: signals,
  })).max(50),
});
const schema = z.object({
  fleet: fleetSchema.nullish().catch({ available: false, truncated: false, instances: [] }),
  acquisition: z.object({
    count, meanMs: duration, recentMaxMs: duration, timeouts: count.nullable(),
  }).nullish(),
  watch: z.object({
    sampledAt: z.string().datetime().nullable(), transitions: count,
    active: signals,
  }).nullish(),
  observedAt: z.string(),
  instanceId: z.string().uuid().optional(),
  limits: z.object({
    mode: z.enum(["disabled", "local", "mysql"]),
    rejected: count, storeErrors: count,
    latencyWarningMs: count, poolWarningPercent: count.min(1).max(100),
  }).optional(),
  http: z.array(z.object({
    operation: z.string(), requests: count, clientErrors: count, serverErrors: count,
    meanMs: duration, recentMaxMs: duration,
  })).max(2),
  pool: z.object({ active: count, idle: count, pending: count, total: count, maximum: count }).nullable(),
});
function ms(value: number | null) {
  return value === null ? "—" : value.toFixed(2) + " ms";
}

function ServerReports({ fleet, current }: {
  fleet: z.infer<typeof fleetSchema>;
  current?: string;
}) {
  const { instances, coverage } = fleet;
  const stale = instances.filter(row => row.stale).length;
  const relatedRule = !fleet.available ? "BankReportingUnknown"
    : coverage && coverage.recent < coverage.minimum
      ? coverage.recent === 0 ? "BankReportingNone" : "BankReportingLow"
      : null;
  return <section aria-label="Server reports">
    <h2>Server reports</h2>
    {relatedRule && <details>
      <summary>Investigate reporting issues</summary>
      <p>Related Prometheus rule: <code>{relatedRule}</code>. This dashboard reads the banking API.
        Check Prometheus for firing alerts and Alertmanager for routing and delivery failures.</p>
      <ol>
        {relatedRule === "BankReportingUnknown" ?
          <li>Check the database read and compare it with the independent timer and exporter status.</li>
          : relatedRule === "BankReportingNone" ?
            <li>Check readiness on each server and verify that report writes can reach the shared database.</li>
            : <li>Compare the deployment replica count and recent restarts with the reporting minimum.</li>}
        <li>Refresh the reports and confirm that the independent probe has a fresh success before closing the incident.</li>
      </ol>
    </details>}
    {!fleet.available ? <Alert severity="warning">Shared reports unavailable. Reporting coverage is unknown. Local metrics are shown below.</Alert> : <>
      <p>Last report from each process in the past 24 hours. Ages are measured at refresh.
        A stale report may belong to a stopped or restarted process.</p>
      {coverage && <>
        <p>Recent reports across all processes: <strong>{coverage.recent}</strong>
          {coverage.minimum > 0 && <> · Configured minimum: <strong>{coverage.minimum}</strong></>}</p>
        {coverage.minimum > 0 && coverage.recent === 0 && <Alert severity="error">
          No recent server reports. Check independent health probes and database connectivity before assuming an outage.
        </Alert>}
        {coverage.recent > 0 && coverage.recent < coverage.minimum && <Alert severity="warning">
          Fewer processes are reporting than expected. Check the deployment and the reporting configuration.
        </Alert>}
      </>}
      {fleet.truncated && <Alert severity="warning">Only the 50 most recent reports are shown.</Alert>}
      {instances.length === 0 ? <p>No shared reports in the past 24 hours.</p> : <>
        {stale > 0 && <Alert severity="warning">Stale reports shown: {stale}. Check server availability before relying on these results.</Alert>}
        {current && !instances.some(row => row.instanceId === current) &&
          <p>The responding process is absent from this list.</p>}
        <div className="scroll"><table aria-label="Latest reports by process">
          <thead><tr>{["Process", "Report age", "Freshness", "Last reported alerts", "State changes"].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{instances.map(row => <tr key={row.instanceId}>
            <th scope="row"><code>{row.instanceId}</code>{row.instanceId === current && <strong> (this server)</strong>}</th>
            <td>{row.ageSeconds} s</td>
            <td>{row.stale ? <strong>Stale</strong> : "Recent"}</td>
            <td>{row.active.length ? row.active.map(signal => signalLabels[signal]).join(", ")
              : row.stale ? "Current state unknown" : "None reported"}</td>
            <td>{row.transitions}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
    </>}
  </section>;
}

export function OperationsPanel() {
  const [automatic, setAutomatic] = useState(false);
  const query = useQuery({
    refetchInterval: automatic ? 30000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: automatic ? "always" : false,
    queryKey: ["/admin/monitoring/operations"],
    queryFn: async ({ signal }) => schema.parse(await get<unknown>("/admin/monitoring/operations", undefined, signal)),
    gcTime: 0,
  });
  // Use the local receipt time to avoid comparing clocks on different servers.
  const received = query.dataUpdatedAt;
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  useEffect(() => {
    if (!received) return;
    const deadline = received + 90_000;
    const check = () => {
      if (Date.now() >= deadline) setExpiredAt(received);
    };
    const timer = window.setTimeout(() => setExpiredAt(received), Math.max(0, deadline - Date.now()));
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [received]);
  const expired = query.isSuccess && received === expiredAt;
  const snapshot = query.isSuccess && !expired ? query.data : null;
  const pool = snapshot?.pool;
  const limits = snapshot?.limits;
  const slow = limits && limits.latencyWarningMs > 0
    ? snapshot?.http.filter(row => row.recentMaxMs !== null && row.recentMaxMs >= limits.latencyWarningMs)
    : [];
  return <div role="tabpanel" aria-label="Operational metrics">
    <p>HTTP, quota and pool metrics describe the responding process. HTTP counts include retries and reset on restart. Refreshes can reach another instance; do not compare counters across different process identifiers. Latencies are request measurements, not confirmed transfer totals.</p>
    <div className="monitor-toolbar">
      <Button disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh metrics</Button>
      <label><input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} /> Refresh every 30 seconds</label>
      {snapshot && <span>Observed {new Date(snapshot.observedAt).toLocaleString()}</span>}
    </div>
    {expired && <Alert severity="warning">Metrics expired after 90 seconds without a successful update. Refresh metrics to check current server status.</Alert>}
    {query.isLoading && <p role="status">Loading operational metrics…</p>}
    {query.isError && <Alert severity="error">
      Operational metrics unavailable. Check the server feature setting or try again.
    </Alert>}
    {(query.isError || expired) && <section aria-label="Monitoring recovery">
      {received > 0 && <p>Last successful refresh: <time dateTime={new Date(received).toISOString()}>
        {new Date(received).toLocaleString()}
      </time></p>}
      <p>Current server status is unknown. Check the independent reporting probe and service readiness.
        If a notification is missing, verify receiver availability and delivery attempts in Alertmanager.</p>
      <p>{automatic ? "Automatic refresh is enabled while this tab is visible." : "Use Refresh metrics to try again."}</p>
    </section>}
    {snapshot && <>
      {snapshot.fleet && <ServerReports fleet={snapshot.fleet} current={snapshot.instanceId} />}
      <p>Process identifier: <code>{snapshot.instanceId ?? "Not reported by this backend"}</code></p>
      {snapshot.watch && <>
        <h2>Performance alerts</h2>
        {snapshot.watch.sampledAt ? <>
          <p>Last server sample {new Date(snapshot.watch.sampledAt).toLocaleString()} · {snapshot.watch.transitions} alert state changes since startup</p>
          {snapshot.watch.active.length === 0
            ? <p>No active alerts at the last sample.</p>
            : <Alert severity="warning"><ul>{snapshot.watch.active.map(signal =>
                <li key={signal}>{signalLabels[signal]}</li>)}</ul></Alert>}
        </> : <p>Waiting for the first server sample.</p>}
      </>}
      {snapshot.http.some(row => row.serverErrors > 0) &&
        <Alert severity="warning">Server errors have been observed since process start. Investigate using restricted operational logs.</Alert>}
      {limits && <>
        <h2>API rate limiting</h2>
        <p>Quota mode: {({disabled:"Disabled",local:"Local",mysql:"Shared MySQL"})[limits.mode]}.
          {" "}Requests limited on this process: {limits.rejected}. Store errors: {limits.storeErrors}.</p>
        {limits.storeErrors > 0 && <Alert severity="error">The quota store has failed since startup. Affected requests were blocked.</Alert>}
        {slow?.map(row => <Alert key={row.operation} severity="warning">
          {row.operation} reached the recent maximum latency threshold of {limits.latencyWarningMs} ms.
        </Alert>)}
      </>}
      <h2>HTTP request health</h2>
      <div className="scroll"><table>
        <thead><tr>{["Operation","Requests","4xx responses","5xx responses","Mean latency","Recent max latency"].map(label =>
          <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{snapshot.http.map(row => <tr key={row.operation}>
          <td>{row.operation}</td><td>{row.requests}</td><td>{row.clientErrors}</td><td>{row.serverErrors}</td>
          <td>{ms(row.meanMs)}</td><td>{ms(row.recentMaxMs)}</td>
        </tr>)}</tbody>
      </table></div>
      <h2>Database connection pool</h2>
      {snapshot.acquisition && <>
        <h3>Connection acquisition</h3>
        <p>{snapshot.acquisition.count} acquisitions · Mean wait {ms(snapshot.acquisition.meanMs)} · Recent maximum {ms(snapshot.acquisition.recentMaxMs)} · Timeouts {snapshot.acquisition.timeouts ?? "unavailable"}</p>
      </>}
      {pool ? <>
        <p>Active connections: {pool.active} of {pool.maximum} configured{pool.maximum > 0 ? ` (${(pool.active / pool.maximum * 100).toFixed(0)}%)` : ""}.</p>
        {(pool.pending > 0 || (pool.maximum > 0 && pool.active * 100 >= pool.maximum * (limits?.poolWarningPercent ?? 100))) &&
          <Alert severity="warning">Database connection pool pressure detected. Check active and waiting connections.</Alert>}
        <div className="scroll"><table>
          <thead><tr>{["Active","Idle","Waiting","Total","Maximum"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody><tr><td>{pool.active}</td><td>{pool.idle}</td><td>{pool.pending}</td><td>{pool.total}</td><td>{pool.maximum}</td></tr></tbody>
        </table></div>
      </> : <p>Connection pool metrics are not available.</p>}
    </>}
  </div>;
}
