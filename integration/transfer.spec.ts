import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:5173";
const recovery = "/transactions/transfer-recovery";
const transfer = "/transactions/transfer-by-number";
const customer = "browser-customer@example.invalid";
const administrator = "browser-admin@example.invalid";

async function login(page: Page, password: string, email = customer) {
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
}

async function call(request: APIRequestContext, method: string, path: string,
  expected: number, token?: string, data?: object, key?: string) {
  const response = await request.fetch(origin + "/api" + path, {
    method, data, maxRedirects: 0,
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(key ? { "Idempotency-Key": key } : {}) },
  });
  expect(response.status(), method + " " + path).toBe(expected);
  return expected === 204 || expected >= 400 ? undefined : response.json();
}

test("real ledger: lost receipt, session expiry, re-login, reload and cancelled late transfer", async ({ page, request }) => {
  test.skip(process.env.BANK_TEST_TRANSFER_ENABLED !== "true", "Requires an explicitly enabled disposable banking stack");
  test.setTimeout(90_000);
  const password = process.env.BANK_TEST_TRANSFER_PASSWORD;
  if (!password) throw Error("Set the disposable test password");
  await page.context().route("**/*", route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const token = (await call(request, "POST", "/auth/login", 200, undefined, { email: customer, password })).accessToken;
  const admin = (await call(request, "POST", "/auth/login", 200, undefined, { email: administrator, password })).accessToken;
  const profile = await call(request, "POST", "/customers/me", 201, token, {
    fullName: "Synthetic Browser Customer", dateOfBirth: "1990-01-01", phone: "9999999999",
    address: "Synthetic test address", pan: "AAAAA0000A", aadhaar: "200000000000",
  });
  await call(request, "POST", "/admin/customers/" + profile.id + "/kyc", 200, admin, { decision: "VERIFIED" });
  const source = await call(request, "POST", "/accounts", 201, token, { type: "SAVINGS" });
  const target = await call(request, "POST", "/accounts", 201, token, { type: "CURRENT" });
  await call(request, "POST", "/admin/cash/deposit", 200, admin, { accountId: source.id, amount: "500.00" }, randomUUID());

  let receipt = 0;
  let key = "";
  let sends = 0;
  // The actual server commits the transfer. Intentionally drop only the browser's response.
  await page.route("**/api/transactions/transfer-by-number", async route => {
    sends++;
    key = route.request().headers()["idempotency-key"];
    const settled = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
    expect(settled.status()).toBe(200);
    receipt = (await settled.json()).transactionId;
    expect(Number.isSafeInteger(receipt) && receipt > 0).toBe(true);
    await route.abort("failed");
  });
  await page.clock.install({ time: new Date() });
  await page.goto("/login");
  await login(page, password);
  await page.getByText("Transfer", { exact: true }).click();
  await page.getByLabel("From account").selectOption(String(source.id));
  await page.getByLabel("To account number").fill(target.accountNumber);
  await page.getByLabel("Amount (INR)").fill("100.01");
  await page.getByText("Review transfer", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "₹100.01" })).toBeVisible();
  await page.getByRole("button", { name: "Send money" }).click();
  await expect(page.getByText(/Transfer status unknown/)).toBeVisible();
  expect(sends).toBe(1);
  expect(key).toMatch(/^[a-f0-9-]{36}$/);

  // Advance the browser clock while the settled payment still has an unknown receipt.
  // The server uses real time; the browser must logout and never auto-resend.
  await page.clock.fastForward(15 * 60 * 1000 + 1000);
  await expect(page).toHaveURL(/\/login$/);
  await page.clock.setSystemTime(new Date());
  await login(page, password);
  await page.getByText("Transfer", { exact: true }).click();
  await page.getByRole("button", { name: "Review saved transfer" }).click();
  await expect(page.getByRole("button", { name: "Send money" })).toBeDisabled();
  // Simulate a status-service outage before allowing a real read-only lookup.
  await page.route("**/api/transactions/transfer-status", route => route.fulfill({status: 503, body: "{}"}), {times: 1});
  await page.getByRole("button", { name: "Check transfer status" }).click();
  await expect(page.getByText(/Status service unavailable/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send money" })).toBeDisabled();
  await expect(page.getByLabel(/I checked my statement/)).toHaveCount(0);
  expect(sends).toBe(1);
  await page.getByRole("button", { name: "Check transfer status" }).click();
  await expect(page.getByText("Transfer complete · " + receipt)).toBeVisible();
  await page.getByRole("button", { name: "Acknowledge receipt" }).click();
  await expect(page.getByRole("button", { name: "Acknowledge receipt" })).toHaveCount(0);
  expect(sends).toBe(1);
  await page.unroute("**/api/transactions/transfer-by-number");

  const payment = { sourceAccountId: source.id, destinationAccountNumber: target.accountNumber, amount: "25.00" };
  const cancelled = randomUUID();
  await call(request, "POST", recovery, 200, token, payment, cancelled);
  await page.reload();
  await login(page, password);
  await page.getByText("Transfer", { exact: true }).click();
  await page.getByRole("button", { name: "Review saved transfer" }).click();
  await page.getByRole("button", { name: "Cancel if not settled" }).click();
  await expect(page.getByText(/Transfer cancelled/)).toBeVisible();
  // A delayed request with the exact cancelled key must be fenced by the ledger.
  await call(request, "POST", transfer, 409, token, payment, cancelled);
  expect(await call(request, "GET", recovery, 200, token)).toEqual([]);

  const sourceAfter = await call(request, "GET", "/accounts/" + source.id, 200, token);
  const targetAfter = await call(request, "GET", "/accounts/" + target.id, 200, token);
  expect(Number(sourceAfter.balance)).toBe(399.99);
  expect(Number(targetAfter.balance)).toBe(100.01);
  const dates = "?from=" + encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())
    + "&to=" + encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString());
  const debit = await call(request, "GET", "/accounts/" + source.id + "/statement" + dates, 200, token);
  const credit = await call(request, "GET", "/accounts/" + target.id + "/statement" + dates, 200, token);
  expect(debit.content).toHaveLength(2);
  expect(credit.content).toHaveLength(1);
  expect(debit.content.filter((p: { transactionId: number }) => p.transactionId === receipt)).toHaveLength(1);
  expect(Number(debit.content.find((p: { transactionId: number }) => p.transactionId === receipt).amount)).toBe(-100.01);
  expect(credit.content[0].transactionId).toBe(receipt);
  expect(Number(credit.content[0].amount)).toBe(100.01);
  await call(request, "GET", "/admin/monitoring/transactions", 403, token);
  await page.getByRole("button", { name: "Log out" }).click();
  await login(page, password, administrator);
  await page.getByRole("link", { name: "Transaction monitoring" }).click();
  await expect(page.locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: new RegExp("^" + receipt + "$") }) }).filter({ hasText: "MATCHED" })).toBeVisible();
  await page.getByRole("tab", { name: "Account reconciliation" }).click();
  await expect(page.getByText("0 discrepancies in 2 records on this page.")).toBeVisible();
  await page.getByRole("tab", { name: "Audit history" }).click();
  await page.getByLabel("Action code").fill("LEDGER_POSTED");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("cell", { name: "LEDGER_POSTED" }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Fraud alerts" }).click();
  await expect(page.getByLabel("Review status")).toBeVisible();
  await page.getByRole("tab", { name: "Operational metrics" }).click();
  await expect(page.getByText("Transfer submission", {exact:true})).toBeVisible();
  await expect(page.getByRole("heading", {name:"Database connection pool"})).toBeVisible();
  await expect(page.getByRole("heading", {name:"Performance alerts"})).toBeVisible();
  await expect(page.getByText(/Last server sample/)).toBeVisible();
  await expect(page.getByText(/Fewer processes are reporting/)).toBeVisible();
  await page.getByText("Investigate reporting issues").click();
  await expect(page.getByText("BankReportingLow", {exact:true})).toBeVisible();
  await expect(page.getByText(/No recent server reports|Reporting coverage is unknown/)).toHaveCount(0);
  const reports = page.getByRole("table", {name:"Latest reports by process"});
  await expect(reports.getByText("(this server)", {exact:true})).toBeVisible();
  await expect(reports.getByText("Recent", {exact:true})).toBeVisible();
  await expect(page.getByRole("heading", {name:"Connection acquisition"})).toBeVisible();
  await expect(page.getByText(/Quota mode: Disabled/)).toBeVisible();
  await expect(page.getByText(/Process identifier:/)).toContainText(/[a-f0-9-]{36}/);
  await page.route("**/api/admin/monitoring/operations", route =>
    route.fulfill({status:503, body:"{}"}), {times:1});
  const refreshMetrics = page.getByRole("button", {name:"Refresh metrics"});
  await refreshMetrics.click();
  const guidance = page.getByRole("region", {name:"Monitoring recovery"});
  await expect(guidance).toContainText("Last successful refresh");
  await expect(reports).toHaveCount(0);
  await refreshMetrics.click();
  await expect(reports).toBeVisible();
  await expect(guidance).toHaveCount(0);
  await call(request, "GET", "/admin/monitoring/operations", 403, token);
  await page.getByRole("tab", {name:"Reconciliation runs"}).click();
  await page.getByRole("button", {name:"Start new run"}).click();
  await page.getByRole("button", {name:"Advance next batch"}).click();
  await expect(page.getByText("Complete", {exact:true})).toBeVisible();
  await expect(page.getByText("No discrepancies recorded on this page.")).toBeVisible();
  await call(request,"GET","/admin/reconciliation/runs",403,token);
  await page.getByRole("tab",{name:"Operational alerts"}).click();
  await expect(page.getByText("No operational alerts on this page.")).toBeVisible();
  await call(request,"GET","/admin/reconciliation/alerts",403,token);
});
