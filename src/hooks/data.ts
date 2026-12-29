import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, cache, get } from "../api/client";
import type { Account, Profile, Row } from "../types";
export function useData<T>(url: string, params?: object) {
  return useQuery({
    queryKey: [url, params],
    enabled: !!url,
    queryFn: () => get<T>(url, params),
  });
}
export const useAccounts = (enabled = true) =>
  useQuery({
    queryKey: ["/accounts"],
    enabled,
    queryFn: async () => {
      const result: Account[] = [];
      for (let page = 0; ; page++) {
        const r = await get<{
          content: Account[];
          totalPages: number;
          page?: { totalPages: number };
        }>("/accounts", { page, size: 100 });
        result.push(...r.content);
        if (
          page + 1 >= (r.page?.totalPages ?? r.totalPages ?? 1) ||
          !r.content.length
        )
          return result;
      }
    },
  });
export const useProfile = () =>
  useQuery({
    queryKey: ["/customers/me"],
    queryFn: async () => {
      try {
        return await get<Profile>("/customers/me");
      } catch (e) {
        if (e instanceof Error && e.cause === 404) return null;
        throw e;
      }
    },
  });
export function useOperation() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  async function send(url: string, data: object = {}, method = "post", requestKey: string = key,
    onFailure?: (error: unknown) => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await api.request<Row>({
        url,
        data,
        method,
        headers: { "Idempotency-Key": requestKey },
      });
      setKey(crypto.randomUUID());
      await cache.invalidateQueries();
      return result.data || ({} as Row);
    } catch (error) {
      onFailure?.(error);
      return;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { send, busy };
}
