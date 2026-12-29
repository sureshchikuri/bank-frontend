import type { Row } from "./types";

type Metadata = { totalPages?: number; number?: number };
export type Statement = Metadata & { content: Row[]; page?: Metadata };

export function statementPages(data: Statement, requested: number) {
  const total = data.totalPages ?? data.page?.totalPages;
  const current = data.number ?? data.page?.number;
  if (
    total == null || !Number.isSafeInteger(total) || total < 0 ||
    (current != null && current !== requested) ||
    (total === 0 ? requested !== 0 || data.content.length !== 0 :
      requested >= total || data.content.length === 0)
  ) return null;
  return total;
}
