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
export const money = (n: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    Number(n),
  );
