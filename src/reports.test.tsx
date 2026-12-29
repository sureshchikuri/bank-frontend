// @vitest-environment jsdom
import { it, expect, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthContext } from "./context/session";
import { api, cache } from "./api/client";
import { ReportsPage } from "./pages/Operations";

afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["cancel", "unmount", "finish"])("handles export %s with a delayed response", async (action) => {
  const create = vi.fn(() => "blob:report");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const request = vi.spyOn(api, "get").mockImplementation(async () => {
    await pending;
    return { data: { text: async () => "id,amount\n1,10" } };
  });
  const view = render(
    <QueryClientProvider client={cache}>
      <AuthContext.Provider value={{
        user: { email: "admin@example.com", admin: true, token: "test" },
        login: vi.fn(), logout: vi.fn(),
      }}>
        <ReportsPage />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Report period"), { target: { value: "2026-12-01" } });
  fireEvent.submit(screen.getByText("Download CSV").closest("form")!);
  if (action === "cancel") fireEvent.click(screen.getByText("Cancel export"));
  if (action === "unmount") view.unmount();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(action !== "finish");
  await act(async () => { release(); await pending; });
  expect(create).toHaveBeenCalledTimes(action === "finish" ? 1 : 0);
  expect(click).toHaveBeenCalledTimes(action === "finish" ? 1 : 0);
  expect(screen.queryByText("Cancel export")).toBeNull();
});

it.each([2, 3])("checks the final customer page with total %i before download", async (totalPages) => {
  const create = vi.fn(() => "blob:statement");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const request = vi.spyOn(api, "get")
    .mockResolvedValueOnce({ data: { content: [{ id: 7, accountNumber: "123", balance: 100 }], totalPages: 1 } })
    .mockResolvedValueOnce({ data: { content: [{ amount: 10 }], page: { number: 0, totalPages: 2 } } })
    .mockResolvedValueOnce({ data: { content: [{ amount: 20 }], page: { number: 1, totalPages } } });
  render(<QueryClientProvider client={cache}><ReportsPage /></QueryClientProvider>);
  await screen.findByRole("option", { name: /123/ });
  fireEvent.change(screen.getByLabelText("From account"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Report period"), { target: { value: "2026-12" } });
  await act(async () => {
    fireEvent.submit(screen.getByText("Download CSV").closest("form")!);
  });
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2][1]?.params).toMatchObject({ page: 1 });
  expect(create).toHaveBeenCalledTimes(totalPages === 2 ? 1 : 0);
});
