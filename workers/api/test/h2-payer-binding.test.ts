import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { productPath } from '../../../src/product-contract.ts';
import { signRequest } from '../../../src/service-auth.ts';
import { VIEWER_HEADER } from '../../../src/api-contract.ts';
import { applySchema } from '../src/d1-schema.ts';
import { applyProductSchema } from '../src/product-schema.ts';
import { addPilotWallet } from '../src/d1-wallet-auth.ts';
import { randomNonce, serviceKey, startWorker } from './fixtures.ts';

const key = serviceKey();
const HOST = 'api.example.dev';
const bindings = { DAIDAI_LAUNCH_MODE: 'hosted', DAIDAI_ENV_PROFILE: 'staging', DAIDAI_ALLOWED_HOST: HOST, DAIDAI_DISTRIBUTED_RATE: '1', DAIDAI_FINANCIAL_DISPATCH: 'disabled' };
let w: Awaited<ReturnType<typeof startWorker>>;
const acct = () => privateKeyToAccount(generatePrivateKey());
const merchant = acct(), otherMerchant = acct(), payer = acct(), payer2 = acct(), stranger = acct();
const lower = (a: { address: string }) => a.address.toLowerCase();
const id = () => randomBytes(16).toString('hex');
const tokens = new Map<string, string>();

async function raw(path: string, method: 'GET' | 'POST', payload?: object, token = '') {
  const body = payload ? JSON.stringify(payload) : '';
  const headers = await signRequest({ ...key, method, path, body, viewerToken: token, nowMs: Date.now(), nonce: randomNonce() });
  const res = await w.mf.dispatchFetch('https://' + HOST + path, { method, body: payload ? body : undefined,
    headers: { ...headers, ...(token ? { [VIEWER_HEADER]: token } : {}), ...(payload ? { 'content-type': 'application/json' } : {}) } });
  return { status: res.status, body: await res.json() as Record<string, any> };
}
async function login(a: ReturnType<typeof acct>) {
  const c = await raw('/v1/wallet/challenge', 'POST', { address: lower(a) });
  const { domain, types, message, primaryType } = c.body.typedData;
  const { EIP712Domain: _d, ...rest } = types;
  const signature = await a.signTypedData({ domain, types: rest, primaryType, message: { ...message, issuedAtMs: BigInt(message.issuedAtMs), expiresAtMs: BigInt(message.expiresAtMs) } });
  const s = await raw('/v1/sessions/wallet', 'POST', { address: lower(a), nonce: c.body.nonce, signature });
  assert.equal(s.status, 200);
  tokens.set(lower(a), s.body.token);
}
const call = (a: ReturnType<typeof acct>, payload: object) => raw(productPath, 'POST', { version: 'p11.v1', ...payload }, tokens.get(lower(a))!);
const draft = (over: Record<string, unknown> = {}) => ({ target: '1500000000', cap: '1100000', expiry: Date.now() + 3_600_000,
  recipient: lower(merchant), approver: lower(payer), payer: lower(payer), ...over });
const save = (a: ReturnType<typeof acct>, d: object, invoice = id()) => call(a, { kind: 'save', id: invoice, key: id(), expected: 0, draft: d }).then(r => ({ ...r, invoice }));

before(async () => {
  w = await startWorker({ keys: { [key.keyId]: key.secret }, audience: 'https://app.example.dev', bindings });
  await applySchema(w.db);
  await applyProductSchema(w.db);
  const now = Date.now();
  for (const [a, role] of [[merchant, 'merchant'], [otherMerchant, 'merchant'], [payer, 'payer'], [payer2, 'payer'], [stranger, 'payer']] as const) {
    await addPilotWallet(w.db, { address: lower(a), role, nowMs: now });
    await login(a);
  }
});
after(async () => { await w?.mf.dispose(); });

test('hosted mode refuses revisions that do not bind the real participants', async () => {
  assert.equal((await save(merchant, draft({ payer: undefined }))).status, 400, 'a payer is required');
  assert.equal((await save(merchant, draft({ recipient: lower(otherMerchant) }))).status, 400, 'recipient must be the authenticated wallet');
  assert.equal((await save(merchant, draft({ approver: lower(payer2) }))).status, 400, 'approver must be the payer');
  assert.equal((await save(merchant, draft({ payer: lower(merchant), approver: lower(merchant) }))).status, 400, 'payer cannot be the recipient');
  const ok = await save(merchant, draft());
  assert.equal(ok.status, 200);
  assert.equal(ok.body.revisions[0].payer, lower(payer));
});

test('the committed digest binds the payer: the same terms for another payer commit to a different digest', async () => {
  const commitDigest = async (p: ReturnType<typeof acct>) => {
    const s = await save(merchant, draft({ payer: lower(p), approver: lower(p) }));
    const c = await call(merchant, { kind: 'commit', id: s.invoice, key: id(), expected: 1 });
    assert.equal(c.status, 200);
    return c.body.revisions[0].digest as string;
  };
  const a = await commitDigest(payer), b = await commitDigest(payer2);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b);
});

test('a committed invoice cannot be re-pointed at another payer or recipient', async () => {
  const s = await save(merchant, draft());
  await call(merchant, { kind: 'commit', id: s.invoice, key: id(), expected: 1 });
  const edit = await call(merchant, { kind: 'save', id: s.invoice, key: id(), expected: 2, draft: draft({ payer: lower(payer2), approver: lower(payer2) }) });
  assert.equal(edit.status, 409, 'committed terms are immutable');
});

test('only the named payer wallet can redeem a share; the capability alone is not enough', async () => {
  const s = await save(merchant, draft());
  await call(merchant, { kind: 'commit', id: s.invoice, key: id(), expected: 1 });
  const code = randomBytes(32).toString('base64url');
  assert.equal((await call(merchant, { kind: 'share', id: s.invoice, code })).body.kind, 'shared');
  const good = await call(payer, { kind: 'redeem', code });
  assert.equal(good.status, 200);
  assert.equal(good.body.revisions[0].payer, lower(payer));
  assert.equal((await call(payer2, { kind: 'redeem', code })).status, 404, 'a different payer wallet is denied');
  assert.equal((await call(stranger, { kind: 'redeem', code })).status, 404);
  assert.equal((await call(otherMerchant, { kind: 'redeem', code })).status, 404);
  await call(merchant, { kind: 'revoke', id: s.invoice });
  assert.equal((await call(payer, { kind: 'redeem', code })).status, 404, 'revocation still applies to the right payer');
});

test('tenant isolation holds: another merchant cannot read or list this merchant invoices', async () => {
  const s = await save(merchant, draft());
  assert.equal((await call(otherMerchant, { kind: 'detail', id: s.invoice })).status, 404);
  const list = await call(otherMerchant, { kind: 'list' });
  assert.ok(!list.body.revisions.some((r: any) => r.id === s.invoice));
  assert.equal((await call(payer, { kind: 'list' })).body.merchant, false, 'a payer wallet has no merchant workspace');
});
