import { createContext, useContext } from "react";
export type Session = { email: string; token: string; admin: boolean; expiresAt?: number };
export const AuthContext = createContext({
  user: null as Session | null,
  login: async (_email: string, _password: string) => {},
  logout: () => {},
});
export const useAuth = () => useContext(AuthContext);
