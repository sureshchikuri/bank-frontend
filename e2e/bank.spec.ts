import { checkCustomer } from "../integration/customer";
import { test, expect } from "@playwright/test";
test("registration, verified customer opening, admin cash and transfer", async ({
  page: p,
}) => {
  const accounts = [
    {
      id: 2,
      accountNumber: "222",
      balance: 0,
      type: "CURRENT",
      status: "ACTIVE",
    },
  ];
  const transferKeys: string[] = [];
  let saved: { key: string; sourceAccountId: number; destinationAccountNumber: string; amount: string } | undefined;
  let transfers = 0,
    registered = false,
    admin = false;
  await p.route("http://localhost:5173/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(4),
      body = req.postDataJSON() || {};
    let json: unknown = {};
    if (path === "/auth/register") registered = true;
    else if (path === "/auth/login") {
      expect(registered).toBeTruthy();
      admin = body.email === "admin@example.test";
      json = {
        accessToken:
          "x." +
          Buffer.from(
            JSON.stringify({ roles: [admin ? "ADMIN" : "CUSTOMER"] }),
          ).toString("base64url") +
          ".x",
      };
    } else {
      expect(req.headers().authorization).toContain("Bearer ");
      if (path === "/customers/me") json = { kycStatus: "VERIFIED" };
      else if (path === "/accounts") {
        if (req.method() === "POST")
          accounts.push({
            id: 1,
            accountNumber: "111",
            balance: 0,
            type: body.type,
            status: "ACTIVE",
          });
        json = { content: accounts, totalPages: 1 };
      } else if (path.endsWith("/statement"))
        json = { content: [], totalPages: 0 };
      else if (path === "/admin/cash/deposit") {
        expect(admin).toBe(true);
        expect(req.headers()["idempotency-key"]).toBeTruthy();
        accounts[1].balance += Number(body.amount);
      } else if (path === "/transactions/transfer-recovery") {
        if (req.method() === "GET") json = saved ? [saved] : [];
        else {
          saved ??= { ...body, key: req.headers()["idempotency-key"] };
          json = saved;
        }
      } else if (path === "/transactions/transfer-recovery/acknowledge") {
        expect(req.headers()["idempotency-key"]).toBe(saved?.key);
        saved = undefined;
        await route.fulfill({ status: 204 });
        return;
      } else if (path === "/transactions/transfer-status") {
        expect(req.headers()["idempotency-key"]).toBe(saved?.key);
        await route.fulfill({ status: 404, json: {} });
        return;
      } else if (path === "/transactions/transfer-by-number") {
        expect(admin).toBe(false);
        expect(accounts[1].balance).toBe(500);
        expect(body.destinationAccountNumber).toBe("300000000001");
        expect(body.amount).toBe("100.01");
        expect(req.headers()["idempotency-key"]).toBeTruthy();
        transfers++;
        transferKeys.push(req.headers()["idempotency-key"]);
        json = transfers === 1 ? {} : { transactionId: 654 };
      } else throw Error(path);
    }
    await route.fulfill({ json });
  });
  const click = (name: string) => p.getByText(name, { exact: true }).click();
  const credentials = async (user: string) => {
    await p.getByLabel("Email address").fill(user + "@example.test");
    await p.getByLabel("Password", { exact: true }).fill("ExampleOnly123");
  };
  const login = async (user: string) => {
    await expect(
      p.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    await credentials(user);
    await click("Sign in");
    await expect(p.getByText("Log out")).toBeVisible();
  };
  await p.goto("/register");
  await credentials("user");
  await p.getByLabel("Confirm password").fill("ExampleOnly123");
  await click("Register");
  await p.waitForURL("**/login");
  await login("user");
  await click("Accounts");
  await click("Open account");
  await click("Create account");
  await expect(p.getByText(/111/)).toBeVisible();
  await click("Log out");
  await login("admin");
  await click("Deposit");
  await p.getByLabel("Account ID").fill("1");
  await p.getByLabel("Amount").fill("500");
  await click("Confirm Deposit");
  await expect(p.getByText("Deposit completed")).toBeVisible();
  await click("Log out");
  await login("user");
  await click("Transfer");
  await p.getByLabel("From account").selectOption("1");
  await p.getByLabel("To account number").fill("300000000001");
  await p.getByLabel("Amount (INR)").fill("100.01");
  await click("Review transfer");
  await expect(p.getByRole("heading", { name: "₹100.01" })).toBeVisible();
  const check = p.getByLabel("Re-enter beneficiary account number");
  await check.fill("300000000002");
  await click("Send money");
  expect(
    await check.evaluate((el: HTMLInputElement) => el.validity.patternMismatch),
  ).toBe(true);
  expect(transfers).toBe(0);
  await p
    .getByLabel("Re-enter beneficiary account number")
    .fill("300000000001");
  await click("Send money");
  await expect(p.getByText(/Transfer status unknown/)).toBeVisible();
  await expect(p.getByText("Send money")).toBeDisabled();
  await expect(p.getByText(/Transfer complete/)).toHaveCount(0);
  await p.reload();
  await login("user");
  await click("Transfer");
  await click("Review saved transfer");
  await p.getByLabel("Re-enter beneficiary account number").fill("300000000001");
  await expect(p.getByText("Send money")).toBeDisabled();
  await click("Check transfer status");
  await p.getByLabel(/I checked my statement/).check();
  await click("Send money");
  await expect(p.getByText(/Transfer complete · 654/)).toBeVisible();
  expect(transfers).toBe(2);
  expect(transferKeys[0]).toBeTruthy();
  expect(transferKeys[1]).toBe(transferKeys[0]);
  await click("Acknowledge receipt");
  await expect(p.getByText("Acknowledge receipt")).toHaveCount(0);
  await click("Log out");
  await checkCustomer(p, "user@example.test", "ExampleOnly123");
});
