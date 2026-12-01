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

test('payer approval and merchant consent are signed in the product, each by the named wallet, over the exact digest', async () => {
  const { invoice, code, digest } = await committed();
  const mt = await call(merchant, { kind: 'agreement-terms', id: invoice });
  assert.equal(mt.status, 200);
  assert.equal(mt.body.agreement.role, 'recipient consent');
  assert.equal(mt.body.agreement.typedData.message.invoiceDigest, '0x' + digest);
  assert.equal(mt.body.agreement.typedData.message.audience, AUD);
  const pt = await call(payer, { kind: 'agreement-terms', id: invoice, code });
  assert.equal(pt.body.agreement.role, 'invoice approval');
  assert.deepEqual([pt.body.agreement.approval, pt.body.agreement.consent], [false, false]);

  const afterMerchant = await call(merchant, { kind: 'agree', id: invoice, signature: await signTerms(merchant, mt.body.agreement.typedData) });
  assert.equal(afterMerchant.body.kind, 'agreed');
  assert.deepEqual([afterMerchant.body.agreement.approval, afterMerchant.body.agreement.consent], [false, true]);
  const afterPayer = await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer, pt.body.agreement.typedData) });
  assert.deepEqual([afterPayer.body.agreement.approval, afterPayer.body.agreement.consent], [true, true]);
  const rows = await w.db.prepare('SELECT role, signer, digest FROM agreements WHERE id = ? ORDER BY role').bind(invoice).all<Record<string, string>>();
  assert.deepEqual(rows.results.map(r => [r.role, r.signer, r.digest]), [['invoice approval', lower(payer), digest], ['recipient consent', lower(merchant), digest]]);
});

test('a signature from the wrong wallet, or over altered terms, is refused and nothing is stored', async () => {
  const { invoice, code } = await committed();
  const pt = await call(payer, { kind: 'agreement-terms', id: invoice, code });
  const wrongWallet = await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer2, pt.body.agreement.typedData) });
  assert.equal(wrongWallet.status, 400);
  const otherDigest = await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer, pt.body.agreement.typedData, m => { m.invoiceDigest = '0x' + 'ab'.repeat(32); }) });
  assert.equal(otherDigest.status, 400, 'a signature over a different digest does not verify');
  const otherAudience = await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer, pt.body.agreement.typedData, m => { m.audience = 'https://evil.example'; }) });
  assert.equal(otherAudience.status, 400);
  const wrongRole = await call(payer, { kind: 'agree', id: invoice, code, signature: await signTerms(payer, pt.body.agreement.typedData, m => { m.purpose = 'recipient consent'; }) });
  assert.equal(wrongRole.status, 400, 'an approval cannot be passed off as the other role');
  assert.equal(Number((await w.db.prepare('SELECT count(*) AS n FROM agreements WHERE id = ?').bind(invoice).first<{ n: number }>())!.n), 0);
});

test('only the named participants can reach the agreement; strangers, other payers and revoked links are denied', async () => {
  const { invoice, code } = await committed();
  assert.equal((await call(stranger, { kind: 'agreement-terms', id: invoice, code })).status, 404);
  assert.equal((await call(payer2, { kind: 'agreement-terms', id: invoice, code })).status, 404);
  assert.equal((await call(payer, { kind: 'agreement-terms', id: invoice })).status, 404, 'no code, not the owner: denied');
  await call(merchant, { kind: 'revoke', id: invoice });
  assert.equal((await call(payer, { kind: 'agreement-terms', id: invoice, code })).status, 404);
});

test('an uncommitted or expired invoice cannot be agreed, and a signature is idempotent and immutable', async () => {
  const draftId = id();
  await call(merchant, { kind: 'save', id: draftId, key: id(), expected: 0, draft: draft() });
  assert.equal((await call(merchant, { kind: 'agreement-terms', id: draftId })).status, 409);

  const { invoice } = await committed();
  const mt = await call(merchant, { kind: 'agreement-terms', id: invoice });
  const signature = await signTerms(merchant, mt.body.agreement.typedData);
  assert.equal((await call(merchant, { kind: 'agree', id: invoice, signature })).status, 200);
  assert.equal((await call(merchant, { kind: 'agree', id: invoice, signature })).status, 200, 'resubmission is idempotent');
  assert.equal(Number((await w.db.prepare('SELECT count(*) AS n FROM agreements WHERE id = ?').bind(invoice).first<{ n: number }>())!.n), 1);
  await assert.rejects(w.db.prepare("UPDATE agreements SET signature = '0x' WHERE id = ?").bind(invoice).run(), /immutable/);
  await assert.rejects(w.db.prepare('DELETE FROM agreements WHERE id = ?').bind(invoice).run(), /retained/);

  const short = await committed(1500);
  await new Promise(r => setTimeout(r, 1700));
  assert.equal((await call(merchant, { kind: 'agreement-terms', id: short.invoice })).status, 409, 'expired authorization cannot be signed');
});

test('cancelling after commitment blocks any new signature on the cancelled revision', async () => {
  const { invoice } = await committed();
  const mt = await call(merchant, { kind: 'agreement-terms', id: invoice });
  const signature = await signTerms(merchant, mt.body.agreement.typedData);
  assert.equal((await call(merchant, { kind: 'cancel', id: invoice, key: id(), expected: 2 })).status, 200);
  const late = await call(merchant, { kind: 'agree', id: invoice, signature });
  assert.notEqual(late.status, 200, 'a cancelled invoice is not agreeable');
  assert.equal(Number((await w.db.prepare('SELECT count(*) AS n FROM agreements WHERE id = ?').bind(invoice).first<{ n: number }>())!.n), 0);
});
