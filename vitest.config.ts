import { configDefaults, defineConfig } from 'vitest/config';

const CORE = { statements: 90, branches: 90, functions: 90, lines: 90 };

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'web/**', 'e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // The entry points only wire the parts together; the parts themselves are tested.
      exclude: ['src/bin/**'],
      reporter: ['text-summary', 'lcov'],
      thresholds: {
        statements: 85,
        branches: 75,
        functions: 85,
        lines: 85,
        // The scoring engine and the GitHub client are what the project stands on.
        'src/scoring/**': CORE,
        'src/github/**': CORE,
      },
    },
  },
});
