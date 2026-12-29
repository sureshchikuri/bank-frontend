import { Decimal } from "decimal.js";
const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });
// Match the server's Asia/Kolkata opening date. UTC arithmetic here operates on calendar days.
export function estimate(
  loan: boolean,
  params: Record<string, string>,
  opening = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10),
) {
  const { principal, rate, tenureMonths } = params,
    months = Number(tenureMonths);
  if (
    !/^\d{1,17}(\.\d{1,2})?$/.test(principal) ||
    Number(principal) <= 0 ||
    !/^\d{1,3}(\.\d{1,4})?$/.test(rate) ||
    Number(rate) > 100 ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > 600
  )
    return;
  const amount = new D(principal),
    r = new D(rate).div(loan ? 1200 : 400),
    factor = r.plus(1);
  if (loan) {
    const growth = factor.pow(months);
    return (
      r.isZero()
        ? amount.div(months)
        : amount.mul(r).mul(growth).div(growth.minus(1))
    ).toFixed(2, D.ROUND_HALF_UP);
  }
  const start = new Date(opening + "T00:00:00Z"),
    end = start.getTime() + months * 30 * 86400000;
  function anniversary(q: number) {
    const y = start.getUTCFullYear(),
      m = start.getUTCMonth() + q * 3;
    return Date.UTC(
      y,
      m,
      Math.min(
        start.getUTCDate(),
        new Date(Date.UTC(y, m + 1, 0)).getUTCDate(),
      ),
    );
  }
  let q = 0;
  while (anniversary(q + 1) <= end) q++;
  const last = anniversary(q),
    fraction = new D(end - last).div(anniversary(q + 1) - last);
  return amount
    .mul(factor.pow(q))
    .mul(r.mul(fraction).plus(1))
    .toFixed(2, D.ROUND_HALF_UP);
}
