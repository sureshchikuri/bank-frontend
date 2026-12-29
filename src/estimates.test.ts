import { it, expect } from "vitest";
import { estimate } from "./estimates";
it("handles zero and nonzero loan interest", () => {
  const terms = { principal: "10000", rate: "12", tenureMonths: "12" };
  expect(estimate(true, terms)).toBe("888.49");
  expect(estimate(true, { ...terms, rate: "0" })).toBe("833.33");
});
it("clamps a January 31 quarterly anniversary to April 30 in a leap year", () => {
  const terms = { principal: "10000", rate: "8", tenureMonths: "3" };
  expect(estimate(false, terms, "2024-01-31")).toBe("10200.00");
  expect(estimate(false, { ...terms, tenureMonths: "1" }, "2024-01-31")).toBe(
    "10066.67",
  );
});
