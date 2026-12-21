// Config for the design lock. Part of the baseline: do not change it after the
// baseline commit.
import { defineConfig } from '@playwright/test';

if (!process.env.URL) throw new Error('Set URL to the site root, for example URL=http://localhost:3000');

export default defineConfig({
  testDir: '.',
  // Not *.spec or *.test, so the project's own test runner leaves these alone.
  testMatch: /.*\.lock\.mjs$/,
  snapshotPathTemplate: 'baseline/{arg}{ext}',
  outputDir: 'test-results',
  // Never write a snapshot unless record.mjs asks for it. A missing one fails.
  updateSnapshots: 'none',
  fullyParallel: true,
  retries: 0,
  timeout: 120_000,
  reporter: [['./reporter.mjs']],
  use: { baseURL: process.env.URL, browserName: 'chromium' },
  expect: {
    timeout: 20_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      // One screenshot pixel per device pixel, so the 2x images phones load are judged too.
      scale: 'device',
      // A pixel counts as changed when its colour moves further than this (0 to 1).
      threshold: 0.2,
      // Changed pixels allowed in a screenshot. design.lock.mjs sets its own
      // limits per slice. This one is for screenshots in interactions.lock.mjs.
      maxDiffPixels: 50,
    },
  },
});
