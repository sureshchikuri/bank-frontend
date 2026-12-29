import { test } from "@playwright/test";
import { checkCustomer } from "./customer";

test("local Spring customer login, statement and logout", async ({ page }) => {
  const { BANK_TEST_EMAIL, BANK_TEST_PASSWORD } = process.env;
  if (!BANK_TEST_EMAIL || !BANK_TEST_PASSWORD)
    throw Error("Set BANK_TEST_EMAIL and BANK_TEST_PASSWORD for a synthetic customer.");
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === "http://127.0.0.1:5173" ? route.continue() : route.abort();
  });
  await checkCustomer(page, BANK_TEST_EMAIL, BANK_TEST_PASSWORD);
});
