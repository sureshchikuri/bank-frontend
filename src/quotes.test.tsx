// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import {
  render,
  cleanup,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { Products } from "./pages/Products";
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});
const offer = {
  businessDate: "2026-12-29",
  penalty: 1,
  interest: 5,
  effectiveAnnualRate: 4,
  penaltyPoints: 1,
  payout: 1005,
};
function mount(loan = false, changed = false) {
  let count = 0;
  vi.spyOn(api, "get").mockImplementation(async (url) => ({
    data:
      url === "/accounts"
        ? { content: [] }
        : url.endsWith("closure-preview")
          ? { ...offer, payout: ++count > 1 && changed ? 1004 : 1005 }
          : [{ id: 7, status: "ACTIVE", principal: 1000 }],
  }));
  render(
    <QueryClientProvider client={cache}>
      <Products loan={loan} />
    </QueryClientProvider>,
  );
}
it.each([true, false])(
  "uses bank terms and removes stale quotes for loan=%s",
  async (loan) => {
    const post = vi
      .spyOn(api, "post")
      .mockResolvedValue({
        data: { annualRate: 5, emi: 510, maturityAmount: 1008 },
      });
    mount(loan);
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "1000" },
    });
    fireEvent.change(screen.getByLabelText("Tenure in months"), {
      target: { value: "2" },
    });
    await screen.findByText(
      loan ? /Monthly EMI/ : /Maturity value/,
      {},
      { timeout: 3000 },
    );
    expect(post).toHaveBeenCalledWith(
      loan ? "/loans/preview" : "/fixed-deposits/preview",
      loan
        ? { principal: "1000", tenureMonths: 2, type: "PERSONAL" }
        : { principal: "1000", tenureDays: 60 },
      expect.anything(),
    );
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "2000" },
    });
    expect(screen.queryByText(/Annual rate 5/)).toBeNull();
    expect(
      screen
        .getByText(loan ? "Apply for loan" : "Open deposit")
        .hasAttribute("disabled"),
    ).toBe(true);
  },
);
it("does not settle a changed payout", async () => {
  const request = vi.spyOn(api, "request");
  mount(false, true);
  fireEvent.click(await screen.findByText("Close"));
  await screen.findByText(/Net payout/);
  fireEvent.click(screen.getByText("Confirm closure"));
  await screen.findByText(/1,004.00/);
  expect(request).not.toHaveBeenCalled();
});
it("settles a confirmed unchanged quote", async () => {
  const request = vi
    .spyOn(api, "request")
    .mockResolvedValue({ data: { amount: 1005, transactionId: 12 } });
  mount();
  fireEvent.click(await screen.findByText("Close"));
  await screen.findByText(/Net payout/);
  fireEvent.click(screen.getByText("Confirm closure"));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/fixed-deposits/7/premature-closure" }),
    ),
  );
});
