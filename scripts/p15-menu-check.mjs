// Mobile menu behaviour check in a real browser. Usage: DAIDAI_CHROMIUM_PATH=... node scripts/p15-menu-check.mjs <origin> [screenshotDir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const origin = process.argv[2] ?? 'http://127.0.0.1:3300';
const out = process.argv[3];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.DAIDAI_CHROMIUM_PATH });
const results = [];
const check = (name, ok) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + name); };
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(origin + '/agent', { waitUntil: 'networkidle' });
  check('desktop link row is hidden on mobile', !(await page.locator('.site-nav').isVisible()));
  const trigger = page.getByRole('button', { name: 'Open menu' });
  check('menu trigger is a labelled button of at least 44px', (await trigger.boundingBox()).height >= 44);
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.waitForTimeout(350);
  if (out) await page.screenshot({ path: out + '/mobile-menu-open.png' });
  check('sheet opens as a dialog with an accessible name', await dialog.isVisible() && !!(await dialog.getAttribute('aria-labelledby')));
  check('focus moves inside the sheet', await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')));
  check('page scroll is locked while open', await page.evaluate(() => getComputedStyle(document.body).overflow === 'hidden' || document.body.hasAttribute('data-scroll-locked')));
  check('menu lists all six real routes', (await dialog.locator('nav a').count()) === 6);
  check('current page is marked', (await dialog.locator('a[aria-current="page"]').count()) === 1);
  check('no horizontal overflow with the sheet open', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check('Tab stays trapped inside the sheet', await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Escape closes the sheet', !(await dialog.isVisible().catch(() => false)));
  check('focus returns to the trigger', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Open menu'));
  await trigger.click();
  await dialog.waitFor();
  await Promise.all([page.waitForURL('**/proof'), dialog.getByRole('link', { name: /Proof/ }).click()]);
  await page.waitForLoadState('networkidle');
  check('a menu link navigates and the sheet is closed on the next page', page.url().endsWith('/proof') && !(await page.getByRole('dialog').isVisible().catch(() => false)));
  check('page can scroll again after navigation', await page.evaluate(() => getComputedStyle(document.body).overflow !== 'hidden'));
} finally { await browser.close(); }
const failed = results.filter(x => !x).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
