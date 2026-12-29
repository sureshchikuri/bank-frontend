// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { MonitoringPage } from "./pages/Monitoring";
afterEach(() => { cleanup(); cache.clear(); vi.restoreAllMocks(); });
function mount() {
  render(<QueryClientProvider client={cache}><MonitoringPage /></QueryClientProvider>);
}
it("flags discrepancies without rounding exact decimal strings and advances the cursor", async () => {
  const get = vi.spyOn(api, "get").mockResolvedValueOnce({ data: Array.from({ length: 50 }, (_, i) => ({
    id: i + 1, postingCount: 2, debitTotal: "9007199254740993.01", netAmount: i === 0 ? "0.01" : "0.00",
    status: i === 0 ? "DISCREPANCY" : "MATCHED",
  })) }).mockResolvedValue({ data: [] });
  mount();
  await screen.findByText("1 discrepancies in 50 records on this page.");
  expect(screen.getAllByText("9007199254740993.01")).toHaveLength(50);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("No records found.");
  expect(get).toHaveBeenLastCalledWith("/admin/monitoring/transactions", expect.objectContaining({ params: { afterId: 50, limit: 50 } }));
  expect(screen.getByText("Page 2")).toBeTruthy();
});
it("applies audit filters and resets pagination when changing views", async () => {
  const get = vi.spyOn(api, "get").mockResolvedValue({ data: [] });
  mount();
  fireEvent.click(screen.getByRole("tab", { name: "Audit history" }));
  fireEvent.change(screen.getByLabelText("Actor user ID"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Action code"), { target: { value: "ledger_posted" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(get).toHaveBeenLastCalledWith("/admin/audit-events", expect.objectContaining({ params: { actor: "7", action: "LEDGER_POSTED", afterId: 0, limit: 50 } })));
  fireEvent.click(screen.getByRole("tab", { name: "Fraud alerts" }));
  fireEvent.change(screen.getByLabelText("Review status"), { target: { value: "ESCALATED" } });
  await waitFor(() => expect(get).toHaveBeenLastCalledWith("/admin/fraud-alerts", expect.objectContaining({ params: { status: "ESCALATED", afterId: 0, limit: 50 } })));
});
it("does not present a successful reconciliation when the API fails", async () => {
  vi.spyOn(api, "get").mockRejectedValue(new Error("offline"));
  mount();
  await screen.findByText(/Could not load monitoring records/);
  expect(screen.queryByText(/discrepancies in/)).toBeNull();
});

it("cancels an obsolete monitoring request when switching views", async () => {
  const read = vi.spyOn(api, "get").mockImplementationOnce((_url, config) =>
    new Promise((_resolve, reject) => {
      config?.signal?.addEventListener?.("abort", () => reject(new Error("aborted")));
    })
  ).mockResolvedValue({ data: [] });
  mount();
  await waitFor(() => expect(read).toHaveBeenCalled());
  const signal = read.mock.calls[0][1]?.signal;
  expect(signal?.aborted).toBe(false);
  fireEvent.click(screen.getByRole("tab", { name: "Account reconciliation" }));
  await screen.findByText("No records found.");
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByText(/Could not load monitoring records/)).toBeNull();
});
it("resets cursor and bounds the next request when page size changes", async () => {
  const read = vi.spyOn(api, "get").mockResolvedValueOnce({ data: Array.from({length: 50}, (_, i) => ({id: i+1, status:"MATCHED"})) })
    .mockResolvedValue({ data: [] });
  mount();
  await screen.findByText("0 discrepancies in 50 records on this page.");
  fireEvent.click(screen.getByRole("button", {name:"Next page"}));
  await screen.findByText("Page 2");
  fireEvent.change(screen.getByLabelText("Rows per page"), {target:{value:"25"}});
  await waitFor(() => expect(read).toHaveBeenLastCalledWith("/admin/monitoring/transactions", expect.objectContaining({params:{afterId:0,limit:25}})));
  expect(screen.getByText("Page 1")).toBeTruthy();
});
