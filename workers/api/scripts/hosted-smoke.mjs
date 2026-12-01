// External smoke test for the hosted Worker (non-spending, read-only). Secrets come from the environment only:
//   DAIDAI_SMOKE_URL, DAIDAI_SMOKE_KEY_ID, DAIDAI_SMOKE_KEY
import { signRequest } from '../../../src/service-auth.ts';
import { VIEWER_HEADER } from '../../../src/api-contract.ts';
const base = process.env.DAIDAI_SMOKE_URL, keyId = process.env.DAIDAI_SMOKE_KEY_ID, secret = process.env.DAIDAI_SMOKE_KEY;
if (!base || !keyId || !secret) { console.error('set DAIDAI_SMOKE_URL, DAIDAI_SMOKE_KEY_ID, DAIDAI_SMOKE_KEY'); process.exit(2); }
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' ' + detail)); };
const nonce = () => Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64url');
const sign = (method, path, body = '', viewerToken = '', over = {}) => signRequest({ keyId, secret, method, path, body, viewerToken, nowMs: Date.now(), nonce: nonce(), ...over });
const call = async (method, path, headers = {}, body) => { const r = await fetch(base + path, { method, headers, body, redirect: 'manual' }); return { status: r.status, headers: r.headers, text: await r.text() }; };

let r = await call('GET', '/v1/health');
check('unsigned health refused (401)', r.status === 401 && !r.text.includes('"ok"'), r.status);
check('no CORS header on refusal', r.headers.get('access-control-allow-origin') === null);
r = await call('GET', '/v1/health', { ...(await sign('GET', '/v1/health')), origin: 'https://evil.example' });
check('browser Origin refused even when signed (401)', r.status === 401, r.status);
const wrong = await sign('GET', '/v1/health', '', '', { secret: secret.slice(1) + 'x' });
r = await call('GET', '/v1/health', wrong);
check('wrong-key signature refused (401)', r.status === 401, r.status);
const stale = await sign('GET', '/v1/health', '', '', { nowMs: Date.now() - 3_600_000 });
r = await call('GET', '/v1/health', stale);
check('stale timestamp refused (401)', r.status === 401, r.status);
const good = await sign('GET', '/v1/health');
r = await call('GET', '/v1/health', good);
check('signed health (200, read-only, execution disabled)', r.status === 200 && /"readOnly":true/.test(r.text) && /"execution":"disabled"/.test(r.text), r.status + r.text);
check('health is no-store', /no-store/.test(r.headers.get('cache-control') ?? ''));
r = await call('GET', '/v1/health', good);
check('replayed nonce refused (401)', r.status === 401, r.status);
const fakeToken = 'A'.repeat(43);
r = await call('GET', '/v1/invoices', { ...(await sign('GET', '/v1/invoices', '', fakeToken)), [VIEWER_HEADER]: fakeToken });
check('signed call with unknown viewer session gives uniform 404', r.status === 404, r.status);
const body = JSON.stringify({ version: 'p11.v1', kind: 'list' });
r = await call('POST', '/v1/product', { ...(await sign('POST', '/v1/product', body, fakeToken)), [VIEWER_HEADER]: fakeToken, 'content-type': 'application/json' }, body);
check('product route with unknown viewer session is denied (404)', r.status === 404, r.status);
r = await call('POST', '/v1/sessions', { ...(await sign('POST', '/v1/sessions', JSON.stringify({ invitation: 'x'.repeat(43) }))), 'content-type': 'application/json' }, JSON.stringify({ invitation: 'x'.repeat(43) }));
check('invalid invitation gives uniform 403', r.status === 403, r.status);
r = await call('GET', '/v1/unknown', await sign('GET', '/v1/unknown'));
check('unknown path refused (400/404)', r.status === 400 || r.status === 404, r.status);
const failed = results.filter(x => !x).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
