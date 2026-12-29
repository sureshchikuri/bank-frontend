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
    authorize(token);
    set({
      email,
      token,
      admin: Array.isArray(claims.roles) && claims.roles.includes("ADMIN"),
    });
  }
  useEffect(() => {
    if (!user) return;
    let timeout: number,
      last = Date.now();
    function expire() {
      logout();
      notify("Session ended. Please sign in again.");
    }
    function reset() {
      if (Date.now() - last >= 900000) return expire();
      last = Date.now();
      clearTimeout(timeout);
      timeout = window.setTimeout(expire, 900000);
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
