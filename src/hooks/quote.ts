import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";

type Quote = {
  annualRate: number;
  emi?: number;
  maturityAmount?: number;
  maturesOn?: string;
};

export function useQuote(loan: boolean, params: Record<string, string>) {
  const months = Number(params.tenureMonths);
  const principal = params.principal;
  const valid =
    /^\d+(\.\d{1,2})?$/.test(principal) &&
    Number(principal) >= (loan ? 0.01 : 1000) &&
    (loan || Number(principal) <= 10000000) &&
    Number.isInteger(months) &&
    months >= 1 &&
    months <= (loan ? 600 : 122);
  const body = loan
    ? { principal, type: params.type, tenureMonths: months }
    : { principal, tenureDays: months * 30 };
  const key = valid ? JSON.stringify(body) : "";
  const [ready, setReady] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setReady(key), 400);
    return () => clearTimeout(timer);
  }, [key]);
  const path = loan ? "/loans/preview" : "/fixed-deposits/preview";
  const query = useQuery({
    queryKey: [path, key],
    enabled: !!key && ready === key,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data } = await api.post<Quote>(path, body, { signal });
      const value = loan ? data.emi : data.maturityAmount;
      if (
        !Number.isFinite(data.annualRate) ||
        typeof value !== "number" ||
        !Number.isFinite(value)
      )
        throw Error("Invalid bank quote");
      return { ...data, value };
    },
  });
  return {
    valid,
    data:
      ready === key && !query.isFetching && !query.isError
        ? query.data
        : undefined,
    error: query.isError,
    retry: query.refetch,
  };
}
