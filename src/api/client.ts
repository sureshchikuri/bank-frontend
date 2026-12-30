import axios from "axios";
import { QueryClient } from "@tanstack/react-query";
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  timeout: 20000,
});
export const extra = import.meta.env.VITE_EXTENDED_API === "true";
let token = "";
export function authorize(t: string) {
  token = t;
}
export function notify(message: string) {
  window.dispatchEvent(new CustomEvent("notice", { detail: message }));
}
api.interceptors.request.use((c) => {
  if (token) c.headers.Authorization = "Bearer " + token;
  return c;
});
api.interceptors.response.use(
  (r) => r,
  (e) => {
    if (axios.isCancel(e)) return Promise.reject(e);
    const code = e.response?.status,
      path = e.config?.url || "";
    if (code === 429) {
      const retry = String(e.response.headers?.["retry-after"] ?? "");
      const wait = /^[1-9]\d{0,3}$/.test(retry) ? "Wait " + retry + " seconds." : "Please wait.";
      notify("Too many requests. " + wait + (path.startsWith("/transactions/")
        ? " Check transfer status before sending again." : ""));
      return Promise.reject(new Error("Request limited", { cause: code }));
    }
    if (
      code === 401 &&
      !path.startsWith("/auth/") &&
      e.config.headers.Authorization === "Bearer " + token
    )
      window.dispatchEvent(new Event("logout"));
    else if (
      !(code === 404 && path === "/customers/me") &&
      !axios.isCancel(e)
    ) {
      notify(
        code === 423
          ? "Card blocked. Contact the bank for a reset."
          : code === 403 && path.startsWith("/cards/")
            ? "Card request denied. Check your PIN before retrying."
            : code === 404 && path.endsWith("transfer-by-number")
              ? "Transfer unavailable. Verify both account numbers."
              : code === 401
                ? "Login failed. Check your email, password and activation."
                : code === 403
                  ? "You do not have access to this operation."
                  : code === 409
                    ? "Request declined. Check available funds, status and request details."
                    : code === 400
                      ? "Check your entries and try again."
                      : code === 404
                        ? "Record or service unavailable."
                        : "Unable to confirm the result. Check your activity before retrying.",
      );
    }
    return Promise.reject(new Error("Request failed", { cause: code }));
  },
);
export async function get<T>(url: string, params?: object, signal?: AbortSignal) {
  return (await api.get<T>(url, { params, ...(signal ? { signal } : {}) })).data;
}
