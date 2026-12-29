export type Account = {
  id: number;
  accountNumber: string;
  type: string;
  balance: number;
  status: string;
};
export type Row = Record<string, string | number>;
export type Profile = {
  fullName: string;
  kycStatus: string;
  phone: string;
  address: string;
  dateOfBirth: string;
  pan?: string;
  aadhaar?: string;
};
const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

export function money(n: number | string) {
  // Preserve exact rupees and paise even in browsers that coerce strings to doubles.
  if (typeof n === "string") {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(n);
    if (match) {
      const fraction = (match[2] ?? "").padEnd(2, "0");
      return inr.formatToParts(BigInt(match[1]))
        .map((part) => part.type === "fraction" ? fraction : part.value)
        .join("");
    }
  }
  return inr.format(Number(n));
}
