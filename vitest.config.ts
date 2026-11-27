import { defineConfig } from 'vitest/config'

/**
 * Vitest — unit + component tests.
 *
 * Coverage gate (D-04, Phase A0 floor): 20% lines / functions / branches /
 * statements. In A0 the measured surface is the code that has tests:
 * `src/api/` (gateway client, errors, pagination) and the shared API states
 * (`ApiState`, `BackendNotReady`). The `include` list expands as page tests
 * land in A1–A4; the gate rises 25% → 30% → 50% on the D-04 schedule.
 * The thresholds are enforced by `vitest run --coverage` in CI.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: ['src/api/**', 'src/components/ui/ApiState.tsx', 'src/pages/BackendNotReady.tsx'],
      thresholds: {
        lines: 20,
        functions: 20,
        branches: 20,
        statements: 20,
      },
    },
  },
})
