import { defineConfig } from 'vitest/config';

/**
 * Vitest replaces Jest (2026-12-08). It bundles the TypeScript suites with
 * esbuild, so no ts-jest transform is needed; strict type-checking of the
 * tests stays a separate step (`pnpm run typecheck`, tsconfig.test.json).
 */
export default defineConfig({
  test: {
    environment: 'node',
    // Unit tests only: fakes for the Express response, a local RSA key pair
    // and a stubbed fetch — no live Keycloak (§10).
    include: ['test/**/*.spec.ts'],
    // Globals stay off; every suite imports describe/it/expect/vi from 'vitest',
    // which keeps the suite free of @types/jest-style global declarations.
    globals: false,
  },
});
