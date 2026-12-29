import { expect, type Page } from "@playwright/test";

export async function checkCustomer(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);

  const response = (path: string, method = "GET") =>
    page.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.origin === new URL(page.url()).origin &&
        url.pathname === "/api" + path && r.request().method() === method;
    });
  const [login, profile, accounts] = await Promise.all([
    response("/auth/login", "POST"),
    response("/customers/me"),
    response("/accounts"),
    page.getByRole("button", { name: "Sign in" }).click(),
  ]);
  for (const r of [login, profile, accounts]) expect(r.status()).toBe(200);
  const first = (await accounts.json()).content[0];
  expect(Boolean(first?.id && first.accountNumber), "Seed a customer account").toBe(true);
  const [statement] = await Promise.all([
    page.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.origin === new URL(page.url()).origin &&
        url.pathname === "/api/accounts/" + first.id + "/statement" &&
        url.searchParams.get("size") === "10" && r.request().method() === "GET";
    }),
    page.locator("a.account").first().click(),
  ]);
  expect(statement.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Account details" })).toBeVisible();
  await expect(page.locator("main section").first()).toContainText(/Page 1 of [1-9]\d*|0 pages/);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/accounts");
  await expect(page).toHaveURL(/\/login$/);
}
