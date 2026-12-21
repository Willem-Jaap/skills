// The behaviour lock: one test for every interaction the user said must keep
// working, and one for every third-party script that has a job to do. Write them
// before changing anything. They must pass on the untouched site, and after the
// baseline commit this file does not change.
//
// Replace the examples. Delete this file if there is truly nothing to lock.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// Example: a menu that must still open.
//
// test('mobile menu opens', async ({ page }) => {
//   await page.goto('/');
//   await page.getByRole('button', { name: 'Menu' }).click();
//   await expect(page.getByRole('link', { name: 'Pricing' })).toBeVisible();
//   await expect(page).toHaveScreenshot('menu-open.png');
// });

// Example: a form that must still validate and submit.
//
// test('signup form answers', async ({ page }) => {
//   await page.goto('/');
//   await page.getByLabel('Email address').fill('not-an-email');
//   await page.getByRole('button', { name: 'Join the list' }).click();
//   await expect(page.getByRole('status')).toHaveText('Please enter a valid email address.');
// });

// Example: analytics that must still record a plain page view. No scroll and no
// click, because that is the visit Lighthouse makes, and many real visitors too.
//
// test('analytics records a page view without interaction', async ({ page }) => {
//   const hit = page.waitForRequest(r => r.url().includes('/g/collect'), { timeout: 15_000 });
//   await page.goto('/');
//   await hit;
// });
