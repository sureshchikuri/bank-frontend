// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { OperationsPanel } from "./pages/OperationalMetrics";
afterEach(() => { cleanup(); cache.clear(); vi.restoreAllMocks(); });
const snapshot = {
  observedAt: "2026-01-01T00:00:00Z",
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
