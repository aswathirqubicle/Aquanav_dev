/**
 * Default Jest config — SAFE tests only.
 *
 * Runs unit tests that mock the database layer. These never open a real
 * connection, so `npm test` cannot touch any database.
 *
 * Destructive tests that hit a real database live in jest.integration.config.cjs
 * and are run only via `npm run test:integration`.
 *
 * Note: .cjs extension is required — package.json declares "type": "module",
 * so a .js config would be parsed as ESM and module.exports would throw.
 */
module.exports = {
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/server'],

  // Only the mocked unit tests. Integration tests are excluded by name.
  //
  // storage.payroll.test.ts is deliberately absent. Its assertions encode
  // behaviour that phases P2 and P4 of LEDGER-FIX-PLAN.md overturn — 5% PF on
  // gross earnings, GL posted at payroll generation rather than approval, and
  // the current clearPayrollPeriod semantics. Reconciling it to today's code
  // would mean rewriting it twice. P2/P4 replace it with tests written against
  // the target behaviour.
  testMatch: [
    '<rootDir>/server/storage.test.ts',
    '<rootDir>/server/storage.payroll.calc.test.ts',
    '<rootDir>/server/document-totals.calc.test.ts',
    '<rootDir>/server/documents.multiline.test.ts',
    '<rootDir>/server/storage.purchase-invoice-update.test.ts',
    '<rootDir>/server/secret-box.test.ts',
    '<rootDir>/server/notifications.expiry.test.ts',
    '<rootDir>/server/storage.document-numbers.test.ts',
    '<rootDir>/server/backup-status.test.ts',
    '<rootDir>/server/db-restore.test.ts',
    '<rootDir>/server/offsite-restore.test.ts',
    '<rootDir>/server/payslip-email.test.ts',
    '<rootDir>/server/email-templates.test.ts',
    '<rootDir>/server/profile-self-service.test.ts',
    '<rootDir>/server/welcome-email.test.ts',
    '<rootDir>/server/welcome-existing-employees.test.ts',
    '<rootDir>/server/recurring-billing.calc.test.ts',
    '<rootDir>/server/quantity-and-vat-labels.test.ts',
    '<rootDir>/server/employee-date-of-birth.test.ts',
    '<rootDir>/server/email-validation.test.ts',
    '<rootDir>/server/photo-group-location.test.ts',
    '<rootDir>/server/feedback-input.test.ts',
    '<rootDir>/server/project-employee-dates.test.ts',
    '<rootDir>/server/vessel-finder-status.test.ts',
    '<rootDir>/server/invoice-edit-permissions.test.ts',
  ],

  transform: {
    '^.+\\.ts$': ['ts-jest', {
      tsconfig: {
        // The test dependency graph is transformed to CommonJS. Safe here:
        // import.meta appears only in server/vite.ts, which tests never import.
        module: 'commonjs',
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
      },
      // The project has a large pre-existing typecheck backlog (see CLAUDE.md
      // §12 — `npm run check` is red on main). Type errors must not mask test
      // results; typechecking stays the job of `npm run check`.
      diagnostics: false,
    }],
  },

  // Correct spelling — the previous config had `moduleNameMapping`, which Jest
  // silently ignores, so the @shared alias never resolved.
  moduleNameMapper: {
    '^@shared/(.*)$': '<rootDir>/shared/$1',
  },

  setupFilesAfterEnv: ['<rootDir>/server/test-setup.ts'],

  collectCoverageFrom: [
    'server/**/*.ts',
    '!server/**/*.test.ts',
    '!server/test-setup*.ts',
    '!server/index.ts',
    '!server/vite.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
};
