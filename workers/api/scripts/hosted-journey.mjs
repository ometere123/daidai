// Hosted end-to-end journey (non-spending). Real browser against the deployed product.
//   DAIDAI_JOURNEY_URL, DAIDAI_CHROMIUM_PATH, DAIDAI_JOURNEY_MERCHANT / _PAYER / _OUTSIDER (single-use invitation codes)
//   DAIDAI_JOURNEY_VIEWPORT=mobile|desktop   DAIDAI_JOURNEY_SHOTS=<dir>   DAIDAI_JOURNEY_EXPECT_PRIOR=<invoice id from an earlier run>
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const env = process.env, base = (env.DAIDAI_JOURNEY_URL ?? '').replace(/\/$/, '');
const need = ['DAIDAI_JOURNEY_URL', 'DAIDAI_CHROMIUM_PATH', 'DAIDAI_JOURNEY_MERCHANT', 'DAIDAI_JOURNEY_PAYER', 'DAIDAI_JOURNEY_OUTSIDER'];
if (need.some(k => !env[k])) { console.error('missing: ' + need.filter(k => !env[k]).join(', ')); process.exit(2); }
const mobile = (env.DAIDAI_JOURNEY_VIEWPORT ?? 'mobile') === 'mobile';
const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const shots = env.DAIDAI_JOURNEY_SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + name); };
const browser = await chromium.launch({ executablePath: env.DAIDAI_CHROMIUM_PATH, headless: true });
let wallet = 0;
const ctxOf = async () => {
  const c = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  await c.exposeFunction('__wallet', () => { wallet++; });
  await c.addInitScript(() => { window.ethereum = { async request() { await window.__wallet(); throw Error('no wallet'); } }; });
  return c;
};
const [mc, pc, oc] = [await ctxOf(), await ctxOf(), await ctxOf()];
const [m, p, o] = [await mc.newPage(), await pc.newPage(), await oc.newPage()];
const body = pg => pg.locator('body').innerText();
const shot = async (pg, name) => { if (shots) await pg.screenshot({ path: `${shots}/${mobile ? 'mobile' : 'desktop'}-${name}.png`, fullPage: true }); };
const login = async (pg, code) => {
  await pg.goto(base + '/login'); await pg.getByLabel('Invitation code').fill(code);
  await Promise.all([pg.waitForURL('**/invoices'), pg.locator('button[type=submit]').click()]);
};
const submit = async (pg, label) => {
  const r = pg.waitForResponse(x => x.url().endsWith('/api/product') && x.request().method() === 'POST');
  await pg.getByRole('button', { name: label, exact: true }).click();
  const res = await r; await pg.waitForLoadState(); return res;
};
const horizontalFit = pg => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
let invoiceId = '';
try {
  await o.goto(base + '/invoices');
  check('anonymous /invoices redirects to /login', o.url().endsWith('/login'));
  await shot(o, 'login');
  await login(m, env.DAIDAI_JOURNEY_MERCHANT);
  check('merchant session established and workspace loads', /invoice/i.test(await body(m)));
  if (env.DAIDAI_JOURNEY_EXPECT_PRIOR) {
    const r = await m.goto(base + '/invoices/' + env.DAIDAI_JOURNEY_EXPECT_PRIOR);
    const t = await body(m);
    check('invoice from the earlier run persisted in hosted D1 with immutable history',
      r?.status() === 200 && /Revision 3 · committed/.test(t) && /Revision 4 · cancelled/.test(t) && /Revision 1 · draft/.test(t));
    await m.goto(base + '/invoices');
  }
  await shot(m, 'merchant-invoices');
  await m.getByRole('link', { name: 'New invoice', exact: true }).click();
  await m.getByLabel('Exact recipient amount (cNGN)').fill('1500');
  await m.getByLabel('Maximum all-in debit (USDt)').fill('1.20');
  await m.getByLabel('Recipient wallet').fill('0x' + '12'.repeat(20));
  await m.getByLabel('Invoice approver wallet').fill('0x' + '34'.repeat(20));
  await shot(m, 'merchant-new-invoice');
  const created = await submit(m, 'Create draft');
  const location = await created.headerValue('location');
  check('draft created and redirected to its detail page', created.status() === 303 && /^\/invoices\/[a-f0-9]{32}$/.test(location ?? ''));
  const invoice = new URL(location, base); await m.waitForURL(invoice.href);
  invoiceId = invoice.pathname.split('/').pop();
  check('exact cNGN target persisted', await m.getByText('1500 cNGN', { exact: true }).isVisible());
  await m.getByLabel('Maximum all-in debit (USDt)').fill('1.10');
  await submit(m, 'Save new revision'); await m.getByText(/Revision 2 · draft/).waitFor();
  const committed = await submit(m, 'Commit invoice terms'); await m.getByText('Committed · awaiting approvals').waitFor();
  const mt = await body(m);
  check('commitment appends immutable revision 3, history retained', committed.status() === 303 && /Revision 3 · committed/.test(mt) && /Revision 1 · draft/.test(mt));
  await shot(m, 'merchant-committed');
  const bad = await mc.request.post(base + '/api/product', { headers: { origin: 'https://example.invalid' }, form: { kind: 'cancel' }, maxRedirects: 0 });
  check('cross-origin mutation denied (403)', bad.status() === 403);
  await submit(m, 'Generate payment link');
  const link = m.getByRole('link', { name: 'Open payer review' }); await link.waitFor();
  const href = await link.getAttribute('href');
  check('revocable share link keeps its capability in the URL fragment', /^\/pay#[A-Za-z0-9_-]{43}$/.test(href ?? ''));
  await login(o, env.DAIDAI_JOURNEY_OUTSIDER);
  const foreign = await o.goto(invoice.href);
  check('another tenant merchant cannot read the invoice (404, no data)', foreign?.status() === 404 && !(await body(o)).includes('1500 cNGN'));
  await login(p, env.DAIDAI_JOURNEY_PAYER);
  const denied = await p.goto(invoice.href);
  check('payer cannot read merchant history by id', denied?.status() === 404 && !(await body(p)).includes('1500 cNGN'));
  await p.goto(new URL(href, base).href);
  const opened = await submit(p, 'Review shared invoice');
  await p.getByRole('heading', { name: 'Committed invoice' }).waitFor();
  const pt = await body(p);
  check('payer sees the committed amount and recipient', opened.status() === 303 && /1500 cNGN/.test(pt) && /0x1212/i.test(pt));
  const unavailable = /Quote unavailable/.test(pt);
  check('quote is a validated indicative quote or a truthful unavailable state; nothing claims settlement',
    (unavailable || /ndicative/.test(pt)) && !/Payment complete/.test(pt));
  console.log('INFO quote state: ' + (unavailable ? 'Quote unavailable' : 'indicative quote shown'));
  await shot(p, 'payer-review');
  const resp = await p.reload();
  check('payer page fits viewport without horizontal overflow', await horizontalFit(p));
  check('private pages are no-store', /no-store|private/.test(resp?.headers()['cache-control'] ?? ''));
  const html = await p.content();
  check('browser HTML contains no service key id or share capability', !html.includes(href.split('#')[1]) && !html.includes('vercel-pilot'));
  await p.goto(base + '/activity'); await shot(p, 'payer-activity');
  check('payer activity never claims settlement', /Not settled|No settlement observations/.test(await body(p)) && !/Settled/.test((await body(p)).replace(/Not settled/g, '')) && !(await p.getByRole('button', { name: /retry|settled/i }).count()));
  await m.goto(base + '/activity'); await shot(m, 'merchant-activity');
  check('merchant activity shows evidence gaps, not settlement', /Settlement activity/.test(await body(m)) && /Not settled|No settlement observations/.test(await body(m)) && !/Settled/.test((await body(m)).replace(/Not settled/g, '')));
  await m.goto(invoice.href); await submit(m, 'Revoke payment links');
  await p.goto(base + '/pay'); await p.reload();
  await p.getByText(/These payment instructions are unavailable/).waitFor();
  check('share revocation takes effect immediately', !(await p.getByRole('heading', { name: 'Committed invoice' }).count()));
  await m.goto(invoice.href); await submit(m, 'Cancel invoice'); await m.getByRole('heading', { name: 'Cancelled' }).waitFor();
  const ct = await body(m);
  check('cancellation retains committed revision history', /Revision 3 · committed/.test(ct) && /Revision 4 · cancelled/.test(ct));
  check('no further edit controls after cancellation', !(await m.getByRole('button', { name: 'Save new revision', exact: true }).count()));
  check('merchant and payer flows made zero wallet-provider calls', wallet === 0);
} catch (e) { check('journey completed without exception: ' + String(e.message).split('\n')[0], false); }
finally { await browser.close(); }
if (invoiceId) console.log('INVOICE ' + invoiceId);
const failed = results.filter(x => !x).length;
console.log(`${results.length - failed}/${results.length} passed (${mobile ? 'mobile' : 'desktop'})`);
process.exit(failed ? 1 : 0);
