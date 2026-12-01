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
const AUD = 'https://app.example.dev';
const bindings = { DAIDAI_LAUNCH_MODE: 'hosted', DAIDAI_ENV_PROFILE: 'staging', DAIDAI_ALLOWED_HOST: HOST, DAIDAI_DISTRIBUTED_RATE: '1', DAIDAI_FINANCIAL_DISPATCH: 'disabled' };
let w: Awaited<ReturnType<typeof startWorker>>;
const acct = () => privateKeyToAccount(generatePrivateKey());
const merchant = acct(), payer = acct(), payer2 = acct(), stranger = acct();
const lower = (a: { address: string }) => a.address.toLowerCase();
const id = () => randomBytes(16).toString('hex');
const tokens = new Map<string, string>();
type Account = ReturnType<typeof acct>;

async function raw(path: string, method: 'GET' | 'POST', payload?: object, token = '') {
  const body = payload ? JSON.stringify(payload) : '';
  const headers = await signRequest({ ...key, method, path, body, viewerToken: token, nowMs: Date.now(), nonce: randomNonce() });
  const res = await w.mf.dispatchFetch('https://' + HOST + path, { method, body: payload ? body : undefined,
    headers: { ...headers, ...(token ? { [VIEWER_HEADER]: token } : {}), ...(payload ? { 'content-type': 'application/json' } : {}) } });
  return { status: res.status, body: await res.json() as Record<string, any> };
}
async function login(a: Account) {
  const c = await raw('/v1/wallet/challenge', 'POST', { address: lower(a) });
  const { domain, types, message, primaryType } = c.body.typedData;
  const { EIP712Domain: _d, ...rest } = types;
  const signature = await a.signTypedData({ domain, types: rest, primaryType, message: { ...message, issuedAtMs: BigInt(message.issuedAtMs), expiresAtMs: BigInt(message.expiresAtMs) } });
  tokens.set(lower(a), (await raw('/v1/sessions/wallet', 'POST', { address: lower(a), nonce: c.body.nonce, signature })).body.token);
}
const call = (a: Account, payload: object) => raw(productPath, 'POST', { version: 'p11.v1', ...payload }, tokens.get(lower(a))!);
const draft = (expiry = Date.now() + 3_600_000) => ({ target: '1500000000', cap: '1100000', expiry, recipient: lower(merchant), approver: lower(payer), payer: lower(payer) });
async function signTerms(a: Account, typedData: any, tamper?: (m: any) => void) {
  const { domain, types, message, primaryType } = structuredClone(typedData);
  tamper?.(message);
  const { EIP712Domain: _d, ...rest } = types;
  return a.signTypedData({ domain, types: rest, primaryType, message: { ...message, expiresAtMs: BigInt(message.expiresAtMs) } });
}
async function committed(expiryMs = 3_600_000) {
  const invoice = id();
  assert.equal((await call(merchant, { kind: 'save', id: invoice, key: id(), expected: 0, draft: draft(Date.now() + expiryMs) })).status, 200);
  const c = await call(merchant, { kind: 'commit', id: invoice, key: id(), expected: 1 });
  assert.equal(c.status, 200);
  const code = randomBytes(32).toString('base64url');
  assert.equal((await call(merchant, { kind: 'share', id: invoice, code })).body.kind, 'shared');
  return { invoice, code, digest: c.body.revisions[0].digest as string };
}

before(async () => {
  w = await startWorker({ keys: { [key.keyId]: key.secret }, audience: AUD, bindings });
  await applySchema(w.db);
  await applyProductSchema(w.db);
  for (const [a, role] of [[merchant, 'merchant'], [payer, 'payer'], [payer2, 'payer'], [stranger, 'payer']] as const) {
    await addPilotWallet(w.db, { address: lower(a), role, nowMs: Date.now() });
    await login(a);
  }
});
after(async () => { await w?.mf.dispose(); });

test('the obligation enters the journal only after both named signatures exist, and both participants then read the same verifiable history', async () => {
  const { invoice, code } = await committed();
  assert.equal((await call(merchant, { kind: 'obligation-import', id: invoice })).status, 409, 'nothing signed yet');
  assert.equal((await call(merchant, { kind: 'obligation', id: invoice })).status, 409, 'not imported yet');
  const mt = await call(merchant, { kind: 'agreement-terms', id: invoice });
  await call(merchant, { kind: 'agree', id: invoice, signature: await signTerms(merchant, mt.body.agreement.typedData) });
  assert.equal((await call(merchant, { kind: 'obligation-import', id: invoice })).status, 409, 'consent alone is not an agreement');
  const pt = await call(payer, { kind: 'agreement-terms', id: invoice, code });
  await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer, pt.body.agreement.typedData) });

  const imported = await call(merchant, { kind: 'obligation-import', id: invoice });
  assert.equal(imported.status, 200);
  const ob = imported.body.obligation;
  assert.deepEqual([ob.state, ob.nextAction], ['AUTHORISED', 'prepare-conversion']);
  assert.equal(ob.chainOk, true);
  assert.deepEqual(ob.decisions.map((d: any) => d.rule + ':' + d.decision), ['agreement-signed:authorized']);
  assert.equal(ob.conversionHash, null);
  assert.equal(ob.payoutHash, null);

  assert.equal((await call(merchant, { kind: 'obligation-import', id: invoice })).body.obligation.decisions.length, 1, 'import is idempotent');
  const asPayer = await call(payer, { kind: 'obligation', id: invoice, code });
  assert.equal(asPayer.status, 200);
  assert.equal(asPayer.body.obligation.decisions[0].hash, ob.decisions[0].hash, 'both parties see the same chain');
  assert.equal(asPayer.body.merchant, false);
});

test('only the named participants can read an obligation, and the product API has no way to claim, dispatch or sign for anyone', async () => {
  const { invoice, code } = await committed();
  assert.equal((await call(stranger, { kind: 'obligation', id: invoice, code })).status, 404);
  assert.equal((await call(payer2, { kind: 'obligation', id: invoice, code })).status, 404);
  assert.equal((await call(payer, { kind: 'obligation', id: invoice })).status, 404, 'no code, not the owner');
  for (const kind of ['claim', 'dispatch', 'send', 'conversion', 'payout', 'handoff', 'confirm']) {
    assert.equal((await call(merchant, { kind, id: invoice, key: id(), expected: 1 })).status, 400, kind + ' is not a product operation');
  }
  const health = await raw('/v1/health', 'GET');
  assert.equal(health.body.execution, 'disabled');
});
