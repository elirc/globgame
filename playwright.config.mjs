import { defineConfig } from "@playwright/test";
const port = process.env.GLOBS_WEB_PORT || "4291";
export default defineConfig({
  testDir: "./browser-tests",
  workers: 1,
  retries: 0,
  timeout: 90000,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile:
          process.env.GLOBS_BROWSER_REPORT || ".verification/browser.json",
      },
    ],
  ],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 1100 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/studio`,
    reuseExistingServer: false,
    timeout: 90000,
  },
});
