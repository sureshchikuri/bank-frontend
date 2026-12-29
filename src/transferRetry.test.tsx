// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { AuthContext, type Session } from "./context/session";
import { TransferPage } from "./pages/Transfer";

afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});

const customer = { email: "test@example.test", token: "fixture", admin: false };

async function review(user: Session, amount: string, receiver = "222222222222") {
  const view = render(
    <QueryClientProvider client={cache}>
      <AuthContext.Provider value={{ user, login: vi.fn(), logout: vi.fn() }}>
        <TransferPage />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByText("111111111111");
  for (const [label, value] of [
    ["From account", "1"], ["To account number", receiver], ["Amount (INR)", amount],
  ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByText("Review transfer"));
  const button = await screen.findByText("Send money");
  return { view, button };
}

async function attempt(user: Session, amount: string, receiver?: string) {
  const { view, button } = await review(user, amount, receiver);
  const status = screen.queryByText("Check transfer status");
  if (status) fireEvent.click(status);
  const check = status ? await screen.findByLabelText(/I checked my statement/) : null;
  if (check) {
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(check);
  }
  fireEvent.click(button);
  await waitFor(() => expect(!!screen.queryByText(/Transfer status unknown|Transfer complete/) || !button.hasAttribute("disabled")).toBe(true));
  view.unmount();
  return !!check;
}

function setup() {
  vi.spyOn(api, "get").mockImplementation(async (url) => ({ data: url === "/transactions/transfer-recovery" ? [] : {
    content: [1, 2, 3].map(id => ({ id, accountNumber: String(id).repeat(12) })),
    totalPages: 1,
  } }));
  vi.spyOn(api, "post").mockImplementation(async (url, data, config) => ({ data: url === "/transactions/transfer-recovery"
    ? { ...(data as object), key: config?.headers?.["Idempotency-Key"] } : {}, status: url === "/transactions/transfer-recovery" ? 200 : 204 }));
  return vi.spyOn(api, "request").mockImplementation(async config => { throw config.url === "/transactions/transfer-status" ? new Error("Not found", { cause: 404 }) : new Error("timeout"); });
}

it("isolates edits and restores the original retry key across navigation", async () => {
  const request = setup();
  const user = { ...customer };
  await attempt(user, "25");
  await attempt(user, "26");
  await attempt(user, "25", "333333333333");
  expect(await attempt(user, "025.00")).toBe(true);
  await attempt({ ...user }, "25");
  const payments = request.mock.calls.filter(([r]) => r.url === "/transactions/transfer-by-number");
  const keys = payments.map(([r]) => r.headers?.["Idempotency-Key"]);
  expect(keys).toHaveLength(5);
  expect(new Set(keys)).toHaveLength(4);
  expect(keys[0]).toBe(keys[3]);
  expect(payments[0][0].data).toEqual(payments[3][0].data);
});

it("retires the key after a confirmed transfer", async () => {
  const request = setup().mockResolvedValueOnce({ data: { transactionId: 7 } });
  const user = { ...customer };
  await attempt(user, "25");
  await attempt(user, "25");
  expect(request.mock.calls[0][0].headers).not.toEqual(request.mock.calls[1][0].headers);
});

it("does not demand statement review after a validation rejection", async () => {
  setup().mockRejectedValue(new Error("invalid", { cause: 400 }));
  const user = { ...customer };
  await attempt(user, "25");
  expect(await attempt(user, "25")).toBe(false);
});

it("keeps a reopened review locked when the earlier request finishes", async () => {
  let finish!: () => void;
  const request = setup().mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: { transactionId: 8 } });
  }));
  const user = { ...customer };
  const first = await review(user, "25");
  fireEvent.click(first.button);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  first.view.unmount();
  const second = await review(user, "25");
  expect(second.button.hasAttribute("disabled")).toBe(true);
  finish();
  await screen.findByText(/earlier request ended/);
  fireEvent.click(second.button);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  null,
  {},
  { id: 7 },
  { transactionId: 0 },
  { transactionId: -1 },
  { transactionId: 2.5 },
  { transactionId: Number.MAX_SAFE_INTEGER + 1 },
  { transactionId: "unknown" },
  { transactionId: 7, status: "PENDING" },
])("requires statement review for an invalid receipt %j", async (data) => {
  const request = setup()
    .mockResolvedValueOnce({ data })
    .mockRejectedValueOnce(new Error("Not found", { cause: 404 }))
    .mockResolvedValueOnce({ data: { transactionId: 987 } });
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Check transfer status"));
  const check = await screen.findByLabelText(/I checked my statement/);
  expect(screen.queryByText(/Transfer complete/)).toBeNull();
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(check);
  fireEvent.click(button);
  await screen.findByText("Transfer complete · 987");
  expect(request.mock.calls[2][0].headers).toEqual(request.mock.calls[0][0].headers);
});

it.each([
  ["99999999999999999.99", "₹99,99,99,99,99,99,99,999.99", "99999999999999999.99"],
  ["0.01", "₹0.01", "0.01"],
  ["0000123456.7", "₹1,23,456.70", "123456.70"],
])("shows and sends the same amount for %s", async (input, display, expected) => {
  const request = setup();
  const { button } = await review({ ...customer }, input);
  expect(screen.getByRole("heading", { name: display })).toBeTruthy();
  fireEvent.click(button);
  await screen.findByText(/Transfer status unknown/);
  expect(request.mock.calls[0][0].data).toMatchObject({ amount: expected });
});

it.each(["100000000000000000", "1.001", "1e5"])(
  "rejects unsupported amount %s before review",
  async (value) => {
    const request = setup();
    render(
      <QueryClientProvider client={cache}>
        <TransferPage />
      </QueryClientProvider>,
    );
    await screen.findByText("111111111111");
    fireEvent.change(screen.getByLabelText("From account"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("To account number"), { target: { value: "222222222222" } });
    fireEvent.change(screen.getByLabelText("Amount (INR)"), { target: { value } });
    fireEvent.click(screen.getByText("Review transfer"));
    await screen.findByText(/Use up to 17 digits/);
    expect(screen.queryByText("Send money")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  },
);

it("recovers an uncertain transfer with the original key and exact payload without resending", async () => {
  const request = setup().mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: { transactionId: 456 } });
  const user = { ...customer };
  await attempt(user, "25");
  const { button } = await review(user, "025.00");
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("Check transfer status"));
  await screen.findByText("Transfer complete · 456");
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toMatchObject({
    url: "/transactions/transfer-status", method: "post",
    headers: request.mock.calls[0][0].headers,
    data: request.mock.calls[0][0].data,
  });
  expect(request.mock.calls[0][0].url).toBe("/transactions/transfer-by-number");
});

it.each([409, 503, "invalid receipt", "network failure"])("blocks payment retry after an inconclusive lookup %s", async (failure) => {
  const request = setup().mockResolvedValueOnce({ data: null });
  if (typeof failure === "number") request.mockRejectedValueOnce(new Error("Unavailable", { cause: failure }));
  else if (failure === "network failure") request.mockRejectedValueOnce(new Error("offline"));
  else request.mockResolvedValueOnce({ data: { transactionId: 5, status: "PENDING" } });
  request.mockRejectedValueOnce(new Error("Not found", { cause: 404 }));
  request.mockResolvedValueOnce({ data: { transactionId: 789 } });
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Check transfer status"));
  await screen.findByText(/Status service unavailable/);
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(screen.queryByLabelText(/I checked my statement/)).toBeNull();
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("Check transfer status"));
  await screen.findByText(/No confirmed receipt available/);
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByLabelText(/I checked my statement/));
  fireEvent.click(button);
  await screen.findByText("Transfer complete · 789");
  expect(request.mock.calls.map(([r]) => r.url)).toEqual([
    "/transactions/transfer-by-number", "/transactions/transfer-status", "/transactions/transfer-status", "/transactions/transfer-by-number",
  ]);
  expect(new Set(request.mock.calls.map(([r]) => r.headers?.["Idempotency-Key"])).size).toBe(1);
});

it("locks retry and repeated status checks until the lookup finishes", async () => {
  let finish!: () => void;
  const request = setup().mockResolvedValueOnce({ data: null })
    .mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ data: { transactionId: 111 } });
    }));
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  const check = await screen.findByText("Check transfer status");
  fireEvent.click(check);
  fireEvent.click(check);
  fireEvent.click(button);
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(request).toHaveBeenCalledTimes(2);
  finish();
  await screen.findByText("Transfer complete · 111");
});

it("recovers server-saved payments after sign-in with no browser-stored information", async () => {
  const request = setup().mockResolvedValueOnce({ data: { transactionId: 1001 } });
  const record = { key: "saved-key", sourceAccountId: 1, destinationAccountNumber: "222222222222", amount: "25.00" };
  vi.mocked(api.get).mockImplementation(async url => ({ data: url === "/transactions/transfer-recovery"
    ? [record] : { content: [{ id: 1, accountNumber: "111111111111" }, { id: 2, accountNumber: "222222222222" }], totalPages: 1 } }));
  render(<QueryClientProvider client={cache}>
    <AuthContext.Provider value={{ user: { ...customer }, login: vi.fn(), logout: vi.fn() }}>
      <TransferPage />
    </AuthContext.Provider>
  </QueryClientProvider>);
  fireEvent.click(await screen.findByText("Review saved transfer"));
  expect(screen.getByText("Send money").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("Check transfer status"));
  await screen.findByText("Transfer complete · 1001");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0]).toMatchObject({
    url: "/transactions/transfer-status", headers: { "Idempotency-Key": record.key },
    data: { sourceAccountId: 1, destinationAccountNumber: record.destinationAccountNumber, amount: record.amount },
  });
  fireEvent.click(screen.getByText("Acknowledge receipt"));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/transactions/transfer-recovery/acknowledge", {},
    { headers: { "Idempotency-Key": record.key } }));
});

it("never settles when preparation finds the same payment from another session", async () => {
  const request = setup();
  vi.mocked(api.post).mockResolvedValueOnce({ data: {
    key: "previous-key", sourceAccountId: 1, destinationAccountNumber: "222222222222", amount: "25.00",
  } });
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  await screen.findByText(/A previous transfer was found/);
  expect(request).not.toHaveBeenCalled();
  expect(button.hasAttribute("disabled")).toBe(true);
});

it("fails closed if the recovery registration fails", async () => {
  const request = setup();
  vi.mocked(api.post).mockRejectedValueOnce(new Error("timeout"));
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  await screen.findByText(/Recovery registration could not be confirmed/);
  expect(request).not.toHaveBeenCalled();
});

it("cancels only through the authenticated recovery endpoint without sending money", async () => {
  const request = setup().mockResolvedValueOnce({ data: null });
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Cancel if not settled"));
  await screen.findByText(/Transfer cancelled/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith("/transactions/transfer-recovery/cancel", {},
    { headers: request.mock.calls[0][0].headers });
});

it("does not claim cancellation on an unexpected successful HTTP response", async () => {
  const request = setup().mockResolvedValueOnce({ data: null });
  const { button } = await review({ ...customer }, "25");
  fireEvent.click(button);
  const cancel = await screen.findByText("Cancel if not settled");
  vi.mocked(api.post).mockResolvedValueOnce({ status: 200, data: {} });
  fireEvent.click(cancel);
  await screen.findByText(/Cancellation not confirmed/);
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Transfer cancelled/)).toBeNull();
});
