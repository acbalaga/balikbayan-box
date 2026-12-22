import { defineConfig, devices } from "@playwright/test";

const PORT = 8788;

export default defineConfig({
  testDir: "apps/web/e2e",
  // CI runners draw WebGL in software, several times slower than a phone or a
  // laptop GPU, so browser tests get more time there.
  timeout: process.env.CI ? 240_000 : 90_000,
  retries: 0,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off" },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  // Serve the built client and the API through wrangler with local D1, so the
  // real _headers (CSP), routes and database apply. Turnstile uses Cloudflare's
  // test keys from .dev.vars.example (the Worker refuses them off localhost).
  // Without --infer-origin-from-routes=false, wrangler shows the Worker the
  // production host from "routes", and the localhost check fails.
  webServer: {
    command: [
      "npm run build",
      "(test -f apps/worker/.dev.vars || cp apps/worker/.dev.vars.example apps/worker/.dev.vars)",
      "npx wrangler d1 migrations apply DB --local -c apps/worker/wrangler.jsonc",
      `npx wrangler dev --infer-origin-from-routes=false -c apps/worker/wrangler.jsonc --port ${PORT} --ip 127.0.0.1`,
    ].join(" && "),
    url: `http://127.0.0.1:${PORT}/`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    env: { WRANGLER_SEND_METRICS: "false" },
  },
});
