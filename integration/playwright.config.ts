import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  retries: 0,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:5173",
    serviceWorkers: "block",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
