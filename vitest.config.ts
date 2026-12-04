import { defineConfig } from 'vitest/config'

/**
 * Vitest — unit + component tests.
 *
 * Coverage gate (D-04, Phase A0 floor): 20% lines / functions / branches /
 * statements. In A0 the measured surface is the code that has tests:
 * `src/api/` (gateway client, errors, pagination) and the shared API states
 * (`ApiState`, `BackendNotReady`). Phase A1 adds the A1–A6 pages
 * (`src/pages/Overview|Settlements|SettlementDetail|Ledger|JournalDetail|
 * LedgerCorrections`), the A1 API layer (`src/api/admin.ts`) and exact
 * minor-unit money (`src/lib/money.ts`) to the measured surface; the gate
 * rises 25% → 30% → 50% on the D-04 schedule. The thresholds are enforced
 * by `vitest run --coverage` in CI.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
    // userEvent typing is slow under coverage instrumentation (and on slow
    // CI runners); the default 5s timeout flakes the interaction-heavy
    // page tests. 15s keeps them green without hiding a real hang.
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: [
        'src/api/**',
        'src/lib/money.ts',
        'src/lib/contrast.ts',
        'src/lib/variants.ts',
        'src/components/ui/ApiState.tsx',
        'src/components/ui/Money.tsx',
        'src/components/ui/PaginationControls.tsx',
        'src/components/ui/Select.tsx',
        'src/pages/BackendNotReady.tsx',
        'src/pages/Overview.tsx',
        'src/pages/Settlements.tsx',
        'src/pages/SettlementDetail.tsx',
        'src/pages/Ledger.tsx',
        'src/pages/JournalDetail.tsx',
        'src/pages/LedgerCorrections.tsx',
      ],
      thresholds: {
        lines: 20,
        functions: 20,
        branches: 20,
        statements: 20,
      },
    },
  },
})
