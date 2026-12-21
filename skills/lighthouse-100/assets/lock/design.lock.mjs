// The design lock: every key page at every viewport, top to bottom, compared
// with the baseline recorded before any change. Part of the baseline: do not
// change it after the baseline commit.
//
// Each slice of the page is compared twice:
//   layout  images hidden, so layout, text, colours and everything drawn on top
//           of an image must match almost exactly
//   images  the full picture, with a budget in proportion to the image area,
//           because re-encoding and resizing an image moves some of its pixels
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const config = JSON.parse(readFileSync(new URL('./lock.config.json', import.meta.url), 'utf8'));
const HIDE_IMAGES = fileURLToPath(new URL('./hide-images.css', import.meta.url));

// Chrome cannot capture a surface taller than about 16,000 device pixels in one
// piece, and a small change disappears in a huge image. So the page is compared
// in slices of this many CSS pixels.
const SLICE = 2000;
// Changed pixels allowed per slice with the images hidden. One changed word of
// text costs more than this, and so does anything that moves by a pixel.
const LAYOUT_LIMIT = 50;
// Share of the image pixels in a slice that may change. Re-encoding at a sane
// quality costs close to nothing, resizing a detailed photo a few tenths of a
// percent. Another image, or another crop, costs many times more.
const IMAGE_RATIO = 0.005;

const slug = path => (path === '/' ? 'home' : path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'home');

// Scroll through the page so lazy content loads, then wait for fonts and images.
async function settle(page, tick) {
  let last = -1;
  for (let i = 0; i < 80; i++) {
    const y = await page.evaluate(() => {
      window.scrollBy(0, Math.round(window.innerHeight * 0.8));
      return Math.round(window.scrollY);
    });
    await tick(150);
    if (y === last) break;
    last = y;
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await tick(150);
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Wait for the images that are on the page and still loading. An image
    // without a box (inside a closed menu, say) may never load, and the wait is
    // capped for the ones that hang.
    const pending = [...document.images].filter(img => !img.complete && img.getClientRects().length > 0);
    await Promise.race([
      Promise.all(pending.map(img => new Promise(done => { img.onload = img.onerror = done; }))),
      new Promise(done => setTimeout(done, 10_000)),
    ]);
  });
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await tick(300);
}

// CSS pixels covered by images and video in each slice of the page.
function imageAreas(page, slices) {
  return page.evaluate(({ slices, SLICE }) => {
    const areas = new Array(slices).fill(0);
    const width = document.documentElement.clientWidth;
    for (const el of document.querySelectorAll('img, video')) {
      if (getComputedStyle(el).visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      const left = Math.max(0, r.left), right = Math.min(width, r.right);
      const top = r.top + window.scrollY, bottom = r.bottom + window.scrollY;
      if (right <= left || bottom <= top) continue;
      for (let i = 0; i < slices; i++) {
        const overlap = Math.min(bottom, (i + 1) * SLICE) - Math.max(top, i * SLICE);
        if (overlap > 0) areas[i] += overlap * (right - left);
      }
    }
    return areas.map(a => Math.min(a, SLICE * width));
  }, { slices, SLICE });
}

for (const vp of config.viewports) {
  test.describe(vp.name, () => {
    const scale = vp.deviceScaleFactor ?? 1;
    test.use({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: scale,
      isMobile: Boolean(vp.mobile),
      hasTouch: Boolean(vp.mobile),
    });

    for (const path of config.pages) {
      test(path, async ({ page }) => {
        // Same clock and same random numbers on every run, so dates, greetings
        // and "random" starting slides do not change between baseline and now.
        const time = config.fixedTime ? new Date(config.fixedTime) : null;
        if (config.freezeTimers) {
          const start = time ?? new Date();
          await page.clock.install({ time: start });
          // Pause a little ahead of the install time: the clock has already
          // ticked on, and it cannot be paused in its own past.
          await page.clock.pauseAt(new Date(start.getTime() + 60_000));
        } else if (time) {
          await page.clock.setFixedTime(time);
        }
        if (config.seedRandom) {
          await page.addInitScript(() => {
            let seed = 20260115;
            Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
          });
        }
        // With frozen timers the page only moves when the test moves the clock,
        // so every run fires exactly the same timers.
        const tick = config.freezeTimers ? ms => page.clock.runFor(ms) : ms => page.waitForTimeout(ms);

        await page.goto(path, { waitUntil: 'load' });
        if (config.freezeTimers) await page.clock.runFor(3_000);
        await settle(page, tick);

        const name = `${slug(path)}-${vp.name}`;
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        // A page that got taller or shorter changed its layout, whatever the pixels say.
        expect.soft(`${height}px`, `${name}: page height`).toMatchSnapshot(`${name}-height.txt`);

        const slices = Math.ceil(height / SLICE);
        const areas = await imageAreas(page, slices);
        const mask = (config.mask ?? []).map(selector => page.locator(selector));
        for (let i = 0; i < slices; i++) {
          const part = `${name}-${String(i).padStart(2, '0')}`;
          const shot = {
            fullPage: true,
            clip: { x: 0, y: i * SLICE, width: vp.width, height: Math.min(SLICE, height - i * SLICE) },
            mask,
          };
          await expect.soft(page, `${part}: layout and text, limit ${LAYOUT_LIMIT} pixels`)
            .toHaveScreenshot(`${part}-layout.png`, { ...shot, stylePath: HIDE_IMAGES, maxDiffPixels: LAYOUT_LIMIT });
          const budget = LAYOUT_LIMIT + Math.round(areas[i] * scale * scale * IMAGE_RATIO);
          await expect.soft(page, `${part}: images, limit ${budget} pixels`)
            .toHaveScreenshot(`${part}.png`, { ...shot, maxDiffPixels: budget });
        }
      });
    }
  });
}
