// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { CardsPage, Products } from "./pages/Products";
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});
it("masks card identifiers and loads the next page by the last ID", async () => {
  const get = vi
    .spyOn(api, "get")
    .mockResolvedValueOnce({
      data: Array.from({ length: 20 }, (_, i) => ({
        id: i + 1,
        lastFour: "12345678",
        type: "DEBIT",
        status: "ACTIVE",
      })),
    })
    .mockResolvedValueOnce({
      data: [{ id: 21, lastFour: "9999", type: "CREDIT" }],
    });
  render(
    <QueryClientProvider client={cache}>
      <CardsPage />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Load more"));
  await screen.findByText(/9999/);
  expect(get).toHaveBeenLastCalledWith("/cards", {
    params: { afterId: 20, limit: 20 },
  });
  expect(document.body.textContent).not.toContain("12345678");
  expect(screen.queryByText("Load more")).toBeNull();
});
it("opens the selected schedule and disables payment when settled", async () => {
  vi.spyOn(api, "get").mockImplementation(async (url) => ({
    data:
      url === "/accounts"
        ? { content: [] }
        : url === "/loans"
          ? [{ id: 17, type: "HOME" }]
          : [{ status: "PAID", number: 1 }],
  }));
  render(
    <QueryClientProvider client={cache}>
      <Products loan />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Schedule"));
  await screen.findByText("PAID");
  expect(screen.getByText("Pay next EMI").hasAttribute("disabled")).toBe(true);
  expect(api.get).toHaveBeenCalledWith("/loans/17/installments", {
    params: undefined,
  });
});
it("clears both masked fields immediately on PIN submission", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    data: [{ id: 9, status: "ACTIVE", lastFour: "1234", dailyLimit: 200 }],
  });
  const send = vi.spyOn(api, "request").mockResolvedValue({ data: "" });
  render(
    <QueryClientProvider client={cache}>
      <CardsPage />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Change PIN"));
  const current = screen.getByLabelText("Current PIN") as HTMLInputElement;
  const replacement = screen.getByLabelText("New PIN") as HTMLInputElement;
  expect(current.type).toBe("password");
  expect(replacement.type).toBe("password");
  fireEvent.change(current, { target: { value: "1234" } });
  fireEvent.change(replacement, { target: { value: "6789" } });
  fireEvent.click(screen.getByText("Save"));
  expect(current.value).toBe("");
  expect(replacement.value).toBe("");
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ url: "/cards/9/pin" }),
  );
  await screen.findByText("Change PIN");
});
it("keeps blocked cards unavailable for self-reactivation", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    data: [{ id: 9, status: "BLOCKED", lastFour: "1234", dailyLimit: 200 }],
  });
  render(
    <QueryClientProvider client={cache}>
      <CardsPage />
    </QueryClientProvider>,
  );
  await screen.findByText(/Contact the bank/);
  expect(screen.queryByText("Activate")).toBeNull();
  expect(screen.queryByText("Change PIN")).toBeNull();
});
