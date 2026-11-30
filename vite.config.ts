import { defineConfig } from 'vitest/config';

// base './' so the build works from any iframe path on CrazyGames (SPEC §19).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // CSS targets old enough that the minifier keeps index.html's -moz- and -ms- user-select
    // prefixes, which the CrazyGames technical requirements list (QA R3-04). Only index.html's
    // small inline style goes through it; src/platform/pageStyle.ts sets the same rule at runtime.
    cssTarget: ['chrome80', 'edge18', 'firefox68', 'safari13'],
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    reportCompressedSize: false,
  },
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
    pool: 'threads',
    maxWorkers: 2,
    watch: false,
    testTimeout: 20000,
  },
});
