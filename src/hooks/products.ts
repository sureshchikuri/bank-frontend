import { useInfiniteQuery } from "@tanstack/react-query";
import { get } from "../api/client";
import type { Row } from "../types";
export function useProducts(path: string) {
  return useInfiniteQuery({
    queryKey: ["products", path],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      get<Row[]>(path, { afterId: pageParam, limit: 20 }),
    getNextPageParam: (rows, _pages, previous) => {
      const last = Number(rows.at(-1)?.id);
      return rows.length === 20 && last > previous ? last : undefined;
    },
  });
}
