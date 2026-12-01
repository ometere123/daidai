// Accessibility scan with axe-core (WCAG 2.1 A/AA rules) on the public routes at mobile and desktop widths.
// axe-core is NOT a project dependency: install it somewhere outside the repo and pass its path:
//   DAIDAI_AXE=<path to axe.min.js> DAIDAI_CHROMIUM_PATH=... node scripts/p15-a11y.mjs <origin> [paths]
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const origin = process.argv[2] ?? 'http://127.0.0.1:3300';
const paths = (process.argv[3] ?? '/,/agent,/proof,/login,/demo').split(',');
const axe = readFileSync(process.env.DAIDAI_AXE, 'utf8');
const browser = await chromium.launch({ executablePath: process.env.DAIDAI_CHROMIUM_PATH });
let violations = 0;
for (const [name, width] of [['mobile', 390], ['desktop', 1440]]) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  for (const path of paths) {
    await page.goto(origin + path, { waitUntil: 'networkidle' });
    await page.addScriptTag({ content: axe });
    const result = await page.evaluate(() => globalThis.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
    for (const v of result.violations) {
      violations++;
      console.log(`${name} ${path} ${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0].target.join(' ')}`);
    }
    console.log(`${name} ${path}: ${result.violations.length} violations, ${result.passes.length} rules passed`);
  }
}
await browser.close();
process.exit(violations ? 1 : 0);
