// Visual capture for the Ledger revamp. Usage: DAIDAI_CHROMIUM_PATH=... node scripts/p15-shots.mjs <origin> <outDir> [paths,comma,separated]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const [origin = 'http://127.0.0.1:3300', out = 'docs/p15-screenshots', list = '/,/agent,/proof,/login,/pay,/demo'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sizes = { desktop: [1440, 900], tablet: [820, 1100], mobile: [390, 844] };
const browser = await chromium.launch({ executablePath: process.env.DAIDAI_CHROMIUM_PATH });
for (const [name, [width, height]] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: name === 'mobile', hasTouch: name !== 'desktop', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const path of list.split(',')) {
    await page.goto(origin + path, { waitUntil: 'networkidle' });
    const slug = path === '/' ? 'home' : path.slice(1).replace(/\W+/g, '-');
    await page.screenshot({ path: `${out}/${name}-${slug}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(`${name} ${path} overflow=${overflow}`);
  }
  await ctx.close();
}
await browser.close();
