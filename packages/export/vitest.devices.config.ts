import { defineConfig } from 'vitest/config';

/** Opens the report on running Android emulators/phones and iOS simulators. */
export default defineConfig({
  test: { include: ['browser-tests/report.devices.ts'], testTimeout: 180_000, hookTimeout: 60_000 },
});
