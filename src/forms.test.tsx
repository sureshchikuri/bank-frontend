// @vitest-environment jsdom
import { it, expect, afterEach, vi } from "vitest";
import {
  screen,
  render,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { LoginPage, RegisterPage } from "./pages/Auth";
import { TransferPage } from "./pages/Transfer";
import { api, cache } from "./api/client";
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
it("requires valid email before login", async () => {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText("Sign in"));
  expect(await screen.findByText("Enter a valid email")).toBeTruthy();
});
it("rejects mismatched passwords", async () => {
  render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>,
  );
  fill("Email address", "a@example.test");
  fill("Password", "password1");
  fill("Confirm password", "password2");
  fireEvent.click(screen.getByText("Register"));
  expect(await screen.findByText("Passwords must match")).toBeTruthy();
});
it("rejects zero and preserves the key after failure", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    data: {
      content: [
        { id: 1, accountNumber: "111" },
        { id: 2, accountNumber: "222222222222" },
      ],
      totalPages: 1,
    },
  });
  vi.spyOn(api, "post").mockImplementation(async (_url, data, config) => ({ data: {
    ...(data as object), key: config?.headers?.["Idempotency-Key"],
  } }));
  const send = vi
    .spyOn(api, "request")
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new Error("Not found", { cause: 404 }))
    .mockResolvedValue({ data: { transactionId: 789 } });
  render(
    <QueryClientProvider client={cache}>
      <TransferPage />
    </QueryClientProvider>,
  );
  await screen.findByText("111");
  fill("From account", "1");
  fill("To account number", "222222222222");
  fill("Amount (INR)", "0");
  fireEvent.click(screen.getByText("Review transfer"));
  expect(await screen.findByText("Amount must be positive")).toBeTruthy();
  fill("Amount (INR)", "25");
  fireEvent.click(screen.getByText("Review transfer"));
  const button = await screen.findByText("Send money");
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Check transfer status"));
  const check = await screen.findByLabelText(/I checked my statement/);
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(2);
  fireEvent.click(check);
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  fireEvent.click(button);
  await screen.findByText(/Transfer complete/);
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[0][0].headers?.["Idempotency-Key"]).toMatch(
    /^[a-f0-9-]{36}$/,
  );
  expect(send.mock.calls[0][0].headers).toEqual(send.mock.calls[1][0].headers);
  expect(send.mock.calls[0][0].headers).toEqual(send.mock.calls[2][0].headers);
});
