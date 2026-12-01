import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { productPath, parseProductReply } from '../../../src/product-contract.ts';
import { signRequest } from '../../../src/service-auth.ts';
import { VIEWER_HEADER } from '../../../src/api-contract.ts';
import { applySchema } from '../src/d1-schema.ts';
import { applyProductSchema } from '../src/product-schema.ts';
import { productHostAllowed, resolveRuntime } from '../src/hosted.ts';
import { randomNonce, seed, serviceKey, startWorker } from './fixtures.ts';

const key = serviceKey();
const hostedEnv = (over: Record<string, string | undefined> = {}) => ({
  DAIDAI_LAUNCH_MODE: 'hosted', DAIDAI_ENV_PROFILE: 'staging', DAIDAI_ALLOWED_HOST: 'daidai-api-staging.example.workers.dev',
  DAIDAI_AUDIENCE: 'https://daidai-product-staging.example.app', DAIDAI_DISTRIBUTED_RATE: '1', DAIDAI_FINANCIAL_DISPATCH: 'disabled',
  DAIDAI_SERVICE_KEYS: JSON.stringify({ [key.keyId]: key.secret }), ...over,
});

test('hosted runtime resolves only for a fully consistent staging or production configuration', () => {
  assert.deepEqual(resolveRuntime(hostedEnv()), { mode: 'hosted', profile: 'staging', host: 'daidai-api-staging.example.workers.dev' });
  assert.equal(resolveRuntime(hostedEnv({ DAIDAI_ENV_PROFILE: 'production' })).mode, 'hosted');
  const bad: Record<string, string | undefined>[] = [
    { DAIDAI_ENV_PROFILE: 'local' }, { DAIDAI_ENV_PROFILE: undefined }, { DAIDAI_ENV_PROFILE: 'prod' },
    { DAIDAI_ALLOWED_HOST: undefined }, { DAIDAI_ALLOWED_HOST: '127.0.0.1' }, { DAIDAI_ALLOWED_HOST: 'localhost' },
    { DAIDAI_ALLOWED_HOST: 'a.b/c' }, { DAIDAI_ALLOWED_HOST: 'Host.Example.com' },
    { DAIDAI_AUDIENCE: 'http://app.example.com' }, { DAIDAI_AUDIENCE: 'https://app.example.com/path' }, { DAIDAI_AUDIENCE: undefined },
    { DAIDAI_AUDIENCE: 'https://daidai-api-staging.example.workers.dev' },
    { DAIDAI_DISTRIBUTED_RATE: undefined }, { DAIDAI_DISTRIBUTED_RATE: '0' },
    { DAIDAI_SERVICE_KEYS: undefined }, { DAIDAI_SERVICE_KEYS: '{"k":"short"}' },
    { DAIDAI_FINANCIAL_DISPATCH: 'enabled' }, { DAIDAI_FINANCIAL_DISPATCH: '' }, { DAIDAI_LOCAL_PRODUCT: 'isolated-miniflare' },
    { DAIDAI_LAUNCH_MODE: 'production' }, { DAIDAI_LAUNCH_MODE: undefined },
  ];
  for (const over of bad) assert.equal(resolveRuntime(hostedEnv(over)).mode, 'closed', JSON.stringify(over));
  assert.equal(resolveRuntime({ DAIDAI_LAUNCH_MODE: 'isolated-local', DAIDAI_FINANCIAL_DISPATCH: 'on' }).mode, 'closed');
  assert.equal(resolveRuntime({ DAIDAI_LAUNCH_MODE: 'isolated-local', DAIDAI_ENV_PROFILE: 'production' }).mode, 'closed');
});

test('product host check is exact per runtime', () => {
  const hosted = resolveRuntime(hostedEnv());
  assert.equal(productHostAllowed(hosted, 'daidai-api-staging.example.workers.dev'), true);
  assert.equal(productHostAllowed(hosted, '127.0.0.1'), false);
  assert.equal(productHostAllowed(hosted, 'evil.example.com'), false);
  assert.equal(productHostAllowed(resolveRuntime({ DAIDAI_LAUNCH_MODE: 'isolated-local' }), '127.0.0.1'), true);
  assert.equal(productHostAllowed({ mode: 'closed' }, '127.0.0.1'), false);
});

test('checked-in migrations apply to an empty database and match the programmatic schema', async () => {
  const read = (n: string) => readFileSync(fileURLToPath(new URL('../migrations/' + n, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
  const { db, mf } = await startWorker({ keys: {} });
  try {
    for (const name of ['0001_core.sql', '0002_product.sql', '0003_wallet_auth.sql', '0004_agreements.sql', '0005_journal.sql', '0006_decisions.sql']) {
      for (const stmt of read(name).split(/;\n\n/).map(s => s.replace(/^(--[^\n]*\n)+/, '').trim()).filter(Boolean)) await db.prepare(stmt).run();
    }
    const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>()).results.map(r => r.name);
    for (const t of ['invoices', 'viewer_sessions', 'viewer_invitations', 'service_nonces', 'launch_rate', 'product_revisions', 'product_shares']) assert.ok(tables.includes(t), t);
    await applySchema(db); // idempotent over the migrated database
  } finally { await mf.dispose(); }
});

test('hosted Worker serves the product route only on its allowed host, no-store, no CORS, with profile audit logs', async () => {
  const bindings = { DAIDAI_LAUNCH_MODE: 'hosted', DAIDAI_ENV_PROFILE: 'staging', DAIDAI_ALLOWED_HOST: 'api.example.dev',
    DAIDAI_DISTRIBUTED_RATE: '1', DAIDAI_FINANCIAL_DISPATCH: 'disabled' };
  const logs: string[] = [];
  const { db, mf } = await startWorker({ keys: { [key.keyId]: key.secret }, audience: 'https://app.example.dev', bindings, logs });
  try {
    const s = await seed(db);
    await applyProductSchema(db);
    await db.prepare("INSERT INTO product_merchants VALUES ('tenant-a','demo-viewer')").run();
    const call = async (host: string, payload: object) => {
      const body = JSON.stringify({ version: 'p11.v1', ...payload });
      const headers = await signRequest({ ...key, method: 'POST', path: productPath, body, viewerToken: s.tokens.demo, nowMs: Date.now(), nonce: randomNonce() });
      return mf.dispatchFetch('https://' + host + productPath, { method: 'POST', body,
        headers: { ...headers, [VIEWER_HEADER]: s.tokens.demo, 'content-type': 'application/json' } });
    };
    const good = await call('api.example.dev', { kind: 'list' });
    assert.equal(good.status, 200);
    assert.match(good.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(good.headers.get('access-control-allow-origin'), null);
    assert.equal(parseProductReply(await good.json())?.merchant, true);
    for (const host of ['other.example.dev', '127.0.0.1']) assert.equal((await call(host, { kind: 'list' })).status, 404, host);
    await new Promise(r => setTimeout(r, 200));
    const line = logs.map(l => { try { return JSON.parse(l); } catch { return null; } }).find(l => l?.route === 'product');
    assert.equal(line?.profile, 'staging');
    assert.equal(typeof line?.ts, 'number');
    assert.ok(!logs.join('\n').includes(s.tokens.demo));
  } finally { await mf.dispose(); }
  const closed = await startWorker({ keys: { [key.keyId]: key.secret }, audience: 'https://app.example.dev', bindings: { ...bindings, DAIDAI_DISTRIBUTED_RATE: '0' } });
  try {
    assert.equal((await closed.mf.dispatchFetch('https://api.example.dev/v1/health')).status, 503);
  } finally { await closed.mf.dispose(); }
});
