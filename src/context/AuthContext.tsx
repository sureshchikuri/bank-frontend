import { AuthContext, type Session } from "./session";
import { useState, useEffect, type ReactNode } from "react";
import { api, authorize, cache, notify } from "../api/client";
export function Provider({ children }: { children: ReactNode }) {
  const [user, set] = useState<Session | null>(null);
  function logout() {
    authorize("");
    cache.clear();
    set(null);
  }
  async function login(email: string, password: string) {
    const {
      data: { accessToken: token },
    } = await api.post("/auth/login", { email, password });
    const claims = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    const expiresAt = typeof claims.exp === "number" && Number.isFinite(claims.exp)
      ? claims.exp * 1000 : undefined;
    if (expiresAt !== undefined && expiresAt <= Date.now()) throw Error("Session already expired");
    authorize(token);
    set({
      email,
      token,
      expiresAt,
      admin: Array.isArray(claims.roles) && claims.roles.includes("ADMIN"),
    });
  }
  useEffect(() => {
    if (!user) return;
    const idleLimit = 15 * 60 * 1000;
    const absoluteDeadline = user.expiresAt ?? Number.POSITIVE_INFINITY;
    let timeout: number,
      last = Date.now();
    function expire() {
      logout();
      notify("Session ended. Please sign in again.");
    }
    function reset() {
      const now = Date.now();
      if (now - last >= idleLimit || now >= absoluteDeadline) return expire();
      last = now;
      clearTimeout(timeout);
      timeout = window.setTimeout(expire, Math.min(idleLimit, absoluteDeadline - now));
    }
    const events = ["keydown", "pointerdown", "pointermove", "scroll", "focus"];
    events.forEach((e) => window.addEventListener(e, reset));
    reset();
    window.addEventListener("logout", expire);
    return () => {
      clearTimeout(timeout);
      events.forEach((e) => window.removeEventListener(e, reset));
      window.removeEventListener("logout", expire);
    };
  }, [user]);
  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
