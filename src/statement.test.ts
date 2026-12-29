import { expect, it } from "vitest";
import { statementPages } from "./statement";

it("accepts both statement page formats and empty results", () => {
  expect(statementPages({ content: [{}], totalPages: 2 }, 0)).toBe(2);
  expect(statementPages({ content: [{}], page: { number: 1, totalPages: 2 } }, 1)).toBe(2);
  expect(statementPages({ content: [], totalPages: 0 }, 0)).toBe(0);
});

it("rejects missing totals, repeated pages and early empty pages", () => {
  expect(statementPages({ content: [{}] }, 0)).toBeNull();
  expect(statementPages({ content: [{}], number: 0, totalPages: 2 }, 1)).toBeNull();
  expect(statementPages({ content: [], totalPages: 2 }, 1)).toBeNull();
});
