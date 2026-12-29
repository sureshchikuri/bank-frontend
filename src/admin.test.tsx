// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { AdminPage } from "./pages/AdminPage";
import { api, cache } from "./api/client";
import type { Row } from "./types";
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});
function mount(kind: string, row: Row) {
  vi.spyOn(api, "get")
    .mockResolvedValueOnce({ data: [{ id: 42, ...row }] })
    .mockResolvedValue({ data: [] });
  const request = vi.spyOn(api, "request").mockResolvedValue({ data: {} });
  render(
    <QueryClientProvider client={cache}>
      <AdminPage kind={kind} />
    </QueryClientProvider>,
  );
  return request;
}
it("requires KYC confirmation and removes the resolved row after refresh", async () => {
  const request = mount("customers", {
    fullName: "Test customer",
    kycStatus: "PENDING",
  });
  fireEvent.click(await screen.findByText("Approve KYC"));
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm"));
  await screen.findByText("No records found.");
  expect(request).toHaveBeenCalledWith(
    expect.objectContaining({
      url: "/admin/customers/42/kyc",
      data: { decision: "VERIFIED" },
    }),
  );
});
it("prevents approval without a current policy quote", async () => {
  mount("loans", { principal: 2000, tenureMonths: 2 });
  expect(
    (await screen.findByText("Approve loan")).hasAttribute("disabled"),
  ).toBe(true);
});
it("defaults to frozen accounts and cancels without sending a request", async () => {
  const request = mount("accounts", { ending: "1234", status: "FROZEN" });
  fireEvent.click(await screen.findByText("Unfreeze"));
  expect(api.get).toHaveBeenCalledWith(
    "/admin/accounts/pending?status=FROZEN",
    expect.anything(),
  );
  fireEvent.click(screen.getByText("Cancel"));
  expect(request).not.toHaveBeenCalled();
});
it("requires a positive amount to clear a presented cheque", async () => {
  const request = mount("cheques", { number: "1002", status: "PRESENTED" });
  fireEvent.click(await screen.findByText("Clear cheque"));
  expect(screen.getByText("Confirm").hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("Cheque amount in INR"), {
    target: { value: "125.50" },
  });
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/cheques/42/clear",
        data: { amount: "125.50" },
      }),
    ),
  );
});
