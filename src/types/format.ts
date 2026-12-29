export function values(f: HTMLFormElement) {
  return Object.fromEntries(
    new FormData(f) as unknown as Iterable<[string, string]>,
  );
}
export const range = (
  from = "2000-01-01",
  to = new Date(Date.now() + 86400000).toISOString().slice(0, 10),
) => ({ from: from + "T00:00:00+05:30", to: to + "T23:59:59.999+05:30" });
