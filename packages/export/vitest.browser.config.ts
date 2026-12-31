import { defineConfig } from 'vitest/config';

/** Opens the report in real browsers. Needs `playwright install chromium webkit`. */
export default defineConfig({
  test: { include: ['browser-tests/report.browser.ts'], testTimeout: 30_000, hookTimeout: 60_000 },
});
