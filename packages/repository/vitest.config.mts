import { defineConfig } from 'vitest/config';

// Unit tests. The emulator-backed tests (test/emulator) run separately:
// pnpm test:emulator (see vitest.emulator.config.mts).
export default defineConfig({
  test: { exclude: ['**/node_modules/**', '**/dist/**', 'test/emulator/**'] },
});
