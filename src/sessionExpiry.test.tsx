// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Provider } from "./context/AuthContext";
import { useAuth } from "./context/session";
import { api, authorize, cache } from "./api/client";

const start = new Date("2026-01-01T00:00:00Z");
let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return <p>{auth.user ? "Signed in" : "Signed out"}</p>;
}

afterEach(() => {
  cleanup();
  authorize("");
  cache.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function signIn(exp?: number) {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  const payload = btoa(JSON.stringify({ roles: ["CUSTOMER"], exp })).replace(/=/g, "");
  vi.spyOn(api, "post").mockResolvedValue({ data: { accessToken: "x." + payload + ".x" } });
  render(<Provider><Probe /></Provider>);
  await act(async () => { await auth.login("synthetic@example.invalid", "test-only"); });
  expect(screen.getByText("Signed in")).toBeTruthy();
}

it("expires at the absolute JWT deadline despite recent activity", async () => {
  await signIn(start.getTime() / 1000 + 60);
  act(() => { vi.advanceTimersByTime(55_000); });
  fireEvent.keyDown(window);
  expect(screen.getByText("Signed in")).toBeTruthy();
  act(() => { vi.advanceTimersByTime(5_001); });
  expect(screen.getByText("Signed out")).toBeTruthy();
});

it("clears the session after fifteen minutes idle when no expiry claim is available", async () => {
  await signIn();
  act(() => { vi.advanceTimersByTime(899_999); });
  expect(screen.getByText("Signed in")).toBeTruthy();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByText("Signed out")).toBeTruthy();
});
