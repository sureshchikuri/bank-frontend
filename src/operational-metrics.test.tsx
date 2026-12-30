// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { OperationsPanel } from "./pages/OperationalMetrics";
afterEach(() => { cleanup(); focusManager.setFocused(undefined); cache.clear(); vi.restoreAllMocks(); });
const snapshot = {
  observedAt: "2026-01-01T00:00:00Z",
  instanceId: "11111111-1111-4111-8111-111111111111",
  http: [{operation:"Transfer submission",requests:12,clientErrors:2,serverErrors:1,meanMs:40.25,recentMaxMs:80}],
  pool: {active:8,idle:0,pending:3,total:8,maximum:8},
};
function mount() { render(<QueryClientProvider client={cache}><OperationsPanel /></QueryClientProvider>); }
it("renders aggregate metrics, warns on pool pressure and refreshes", async () => {
  const read = vi.spyOn(api,"get").mockResolvedValue({data:snapshot});
  mount();
  await screen.findByText("40.25 ms");
  expect(screen.getByText(/pool pressure detected/)).toBeTruthy();
  expect(screen.getByText(/Server errors have been observed/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});
it("does not invent metrics when the endpoint fails or returns invalid data", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{unrecognized:true}});
  mount();
  await screen.findByText(/Operational metrics unavailable/);
  expect(screen.queryByText("40.25 ms")).toBeNull();
});
it("labels unavailable pool data and handles zero traffic", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,pool:null,http:[{operation:"Transfer status lookup",requests:0,clientErrors:0,serverErrors:0,meanMs:null,recentMaxMs:null}]}});
  mount();
  await screen.findByText("Connection pool metrics are not available.");
  expect(screen.queryByText(/pool pressure detected/)).toBeNull();
  expect(screen.getAllByText("—")).toHaveLength(2);
});

it("labels process-local snapshots and replaces the process identifier on refresh", async () => {
  const other = "22222222-2222-4222-8222-222222222222";
  vi.spyOn(api,"get").mockResolvedValueOnce({data:snapshot})
    .mockResolvedValueOnce({data:{...snapshot,instanceId:other,http:[{...snapshot.http[0],requests:0,clientErrors:0,serverErrors:0,meanMs:null,recentMaxMs:null}],pool:{...snapshot.pool,active:2,pending:0}}});
  mount();
  await screen.findByText(snapshot.instanceId);
  expect(screen.getByText("Active connections: 8 of 8 configured (100%).")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText(other);
  expect(screen.queryByText(snapshot.instanceId)).toBeNull();
  expect(screen.getByText("Active connections: 2 of 8 configured (25%).")).toBeTruthy();
  expect(screen.queryByText(/pool pressure detected/)).toBeNull();
});
it("supports older backends without an instance identifier", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,instanceId:undefined}});
  mount();
  await screen.findByText("Not reported by this backend");
});

it("shows shared quota failures and configured latency and pool thresholds", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,
    limits:{mode:"mysql",rejected:6,storeErrors:1,latencyWarningMs:80,poolWarningPercent:75},
    pool:{...snapshot.pool,active:6,idle:2,pending:0}}});
  mount();
  await screen.findByText(/Shared MySQL/);
  expect(screen.getByText(/Requests limited on this process: 6/)).toBeTruthy();
  expect(screen.getByText(/quota store has failed/)).toBeTruthy();
  expect(screen.getByText(/latency threshold of 80 ms/)).toBeTruthy();
  expect(screen.getByText(/pool pressure detected/)).toBeTruthy();
});
it("does not warn on disabled latency thresholds or below-threshold occupancy", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,
    limits:{mode:"local",rejected:1,storeErrors:0,latencyWarningMs:0,poolWarningPercent:90},
    pool:{...snapshot.pool,active:7,idle:1,pending:0}}});
  mount();
  await screen.findByText(/Quota mode: Local/);
  expect(screen.queryByText(/latency threshold|pool pressure detected|quota store has failed/)).toBeNull();
});

it("displays only the current process's sampled alerts and connection waits", async () => {
  const watch = {sampledAt:snapshot.observedAt, transitions:2, active:["ACQUISITION_TIMEOUT","TRANSFER_LATENCY"]};
  vi.spyOn(api,"get").mockResolvedValueOnce({data:{...snapshot, watch,
    acquisition:{count:90,meanMs:1.1,recentMaxMs:87,timeouts:2}}})
    .mockResolvedValueOnce({data:{...snapshot,watch:{...watch,active:[],transitions:4},acquisition:null}});
  mount();
  await screen.findByText("Database connection timeout");
  expect(screen.getByText("Slow transfer submissions")).toBeTruthy();
  expect(screen.getByText(/Mean wait 1.10 ms.*Timeouts 2/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText("No active alerts at the last sample.");
  expect(screen.queryByText("Database connection timeout")).toBeNull();
  expect(screen.queryByText("Connection acquisition")).toBeNull();
});
it("distinguishes a pending sample from a healthy sample and defaults to manual refresh", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,watch:{sampledAt:null,transitions:0,active:[]}}});
  mount();
  await screen.findByText("Waiting for the first server sample.");
  expect(screen.queryByText(/No active alerts/)).toBeNull();
  const toggle=screen.getByRole("checkbox",{name:"Refresh every 30 seconds"}) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  fireEvent.click(toggle);
  expect(toggle.checked).toBe(true);
});

const shared = {
  available: true, truncated: false,
  instances: [
    { instanceId: snapshot.instanceId, ageSeconds: 4, stale: false, transitions: 3, active: ["LOOKUP_LATENCY"] },
    { instanceId: "22222222-2222-4222-8222-222222222222", ageSeconds: 123, stale: true, transitions: 0, active: [] },
  ],
};
it("distinguishes a stale peer from a fresh report and clears old rows on refresh", async () => {
  vi.spyOn(api,"get").mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,truncated:true}}})
    .mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,instances:[]}}});
  mount();
  await screen.findByRole("table", {name:"Latest reports by process"});
  expect(screen.getByText("(this server)")).toBeTruthy();
  expect(screen.getByText("Slow status lookups")).toBeTruthy();
  expect(screen.getByText("Current state unknown")).toBeTruthy();
  expect(screen.getByText("123 s")).toBeTruthy();
  expect(screen.getByText(/Only the 50 most recent/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText("No shared reports in the past 24 hours.");
  expect(screen.queryByText("Stale")).toBeNull();
  expect(screen.queryByText("Slow status lookups")).toBeNull();
});
it("preserves local data and hides unrecognized shared signals", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,fleet:{...shared,
    instances:[{...shared.instances[0],active:["unexpected-marker"]}]}}});
  mount();
  await screen.findByText(/Shared reports unavailable/);
  expect(screen.getByText("40.25 ms")).toBeTruthy();
  expect(screen.queryByText(/unexpected-marker/)).toBeNull();
});
it("keeps shared reports optional for older services", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:snapshot});
  mount();
  await screen.findByText("40.25 ms");
  expect(screen.queryByRole("heading",{name:"Server reports"})).toBeNull();
});

it("warns on a missing reporter and removes the warning when reporting recovers", async () => {
  vi.spyOn(api,"get")
    .mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,instances:[],coverage:{recent:0,minimum:2}}}})
    .mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,truncated:true,coverage:{recent:51,minimum:51}}}});
  mount();
  await screen.findByText(/No recent server reports/);
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText(/Only the 50 most recent/);
  expect(screen.queryByText(/No recent server reports|Fewer processes are reporting/)).toBeNull();
  expect(screen.getAllByText("51")).toHaveLength(2);
});
it("does not report a shortfall when the minimum is disabled", async () => {
  vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,fleet:{...shared,instances:[],coverage:{recent:0,minimum:0}}}});
  mount();
  await screen.findByText(/Recent reports across all processes/);
  expect(screen.queryByText(/Configured minimum|Fewer processes|No recent server reports/)).toBeNull();
});

it("hides an expired snapshot on tab return and restores it only after a new response", async () => {
  const read = vi.spyOn(api,"get").mockResolvedValue({data:{...snapshot,fleet:shared}});
  mount();
  await screen.findByText("40.25 ms");
  const received = cache.getQueryState(["/admin/monitoring/operations"])!.dataUpdatedAt;
  const clock = vi.spyOn(Date,"now").mockReturnValue(received + 89999);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(screen.getByText("40.25 ms")).toBeTruthy();
  clock.mockReturnValue(received + 90000);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(screen.getByText(/Metrics expired/)).toBeTruthy();
  expect(screen.queryByText("40.25 ms")).toBeNull();
  expect(screen.queryByRole("table",{name:"Latest reports by process"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText("40.25 ms");
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/Metrics expired/)).toBeNull();
});

it("refreshes on tab return only when automatic updates are enabled", async () => {
  const read = vi.spyOn(api,"get").mockResolvedValueOnce({data:snapshot})
    .mockResolvedValue({data:{...snapshot, fleet:shared}});
  mount();
  await screen.findByText("40.25 ms");
  async function returnToTab() {
    await act(async () => { focusManager.setFocused(false); });
    await act(async () => { focusManager.setFocused(true); });
  }
  await returnToTab();
  expect(read).toHaveBeenCalledTimes(1);
  const toggle = screen.getByRole("checkbox", {name:"Refresh every 30 seconds"});
  fireEvent.click(toggle);
  await returnToTab();
  await screen.findByRole("table",{name:"Latest reports by process"});
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(toggle);
  await returnToTab();
  expect(read).toHaveBeenCalledTimes(2);
});

it("distinguishes low coverage from an unreadable report store", async () => {
  vi.spyOn(api,"get")
    .mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,coverage:{recent:1,minimum:2}}}})
    .mockResolvedValueOnce({data:{...snapshot,fleet:{available:false,truncated:false,instances:[],coverage:null}}});
  mount();
  await screen.findByText(/Fewer processes are reporting/);
  expect(screen.queryByText(/No recent server reports/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  await screen.findByText(/Reporting coverage is unknown/);
  expect(screen.queryByText(/Fewer processes|No recent server reports/)).toBeNull();
  expect(screen.getByText("40.25 ms")).toBeTruthy();
});

it("updates the related rule and clears guidance when coverage recovers", async () => {
  const read = vi.spyOn(api,"get");
  for (const recent of [1,0,null,2]) {
    read.mockResolvedValueOnce({data:{...snapshot,fleet:{...shared,available:recent !== null,
      coverage:recent === null ? null : {recent,minimum:2}}}});
  }
  mount();
  const refresh = () => fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  fireEvent.click(await screen.findByText("Investigate reporting issues"));
  await screen.findByText("BankReportingLow");
  refresh();
  await screen.findByText("BankReportingNone");
  refresh();
  await screen.findByText("BankReportingUnknown");
  refresh();
  await waitFor(() => expect(screen.queryByText("Investigate reporting issues")).toBeNull());
  expect(screen.getByText("40.25 ms")).toBeTruthy();
});

it("shows only the last successful refresh time during a failed update and recovers", async () => {
  vi.spyOn(api,"get").mockResolvedValueOnce({data:{...snapshot,fleet:shared}})
    .mockRejectedValueOnce(new Error("synthetic-private-marker"))
    .mockResolvedValueOnce({data:snapshot});
  mount();
  await screen.findByRole("table",{name:"Latest reports by process"});
  const last = cache.getQueryState(["/admin/monitoring/operations"])!.dataUpdatedAt;
  const refresh = () => fireEvent.click(screen.getByRole("button",{name:"Refresh metrics"}));
  refresh();
  const guidance = await screen.findByRole("region",{name:"Monitoring recovery"});
  expect(guidance.querySelector("time")?.dateTime).toBe(new Date(last).toISOString());
  expect(screen.queryByText("40.25 ms")).toBeNull();
  expect(screen.queryByText(/synthetic-private-marker/)).toBeNull();
  expect(screen.queryByRole("table",{name:"Latest reports by process"})).toBeNull();
  refresh();
  await screen.findByText("40.25 ms");
  expect(screen.queryByRole("region",{name:"Monitoring recovery"})).toBeNull();
});
