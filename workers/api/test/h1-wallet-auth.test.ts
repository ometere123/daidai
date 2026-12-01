import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { signRequest } from '../../../src/service-auth.ts';
import { VIEWER_HEADER } from '../../../src/api-contract.ts';
import { walletSignInTypedData } from '../../../src/wallet-auth.ts';
import { sha256Hex } from '../../../src/service-auth.ts';
import { applySchema } from '../src/d1-schema.ts';
import { applyProductSchema } from '../src/product-schema.ts';
import { addPilotWallet } from '../src/d1-wallet-auth.ts';
import { AUDIENCE, randomNonce, serviceKey, startWorker } from './fixtures.ts';

const key = serviceKey();
let w: Awaited<ReturnType<typeof startWorker>>;
const merchant = privateKeyToAccount(generatePrivateKey());
const payer = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const attacker = privateKeyToAccount(generatePrivateKey());

before(async () => {
  w = await startWorker({ keys: { [key.keyId]: key.secret } });
  await applySchema(w.db);
  await applyProductSchema(w.db);
  await addPilotWallet(w.db, { address: merchant.address.toLowerCase(), role: 'merchant', nowMs: Date.now() });
  await addPilotWallet(w.db, { address: payer.address.toLowerCase(), role: 'payer', nowMs: Date.now() });
});
after(async () => { await w?.mf.dispose(); });

async function post(path: string, payload: object, extra: Record<string, string> = {}) {
  const body = JSON.stringify(payload);
  const headers = await signRequest({ ...key, method: 'POST', path, body, viewerToken: '', nowMs: Date.now(), nonce: randomNonce() });
  const res = await w.mf.dispatchFetch('http://127.0.0.1' + path, { method: 'POST', body, headers: { ...headers, 'content-type': 'application/json', ...extra } });
  return { status: res.status, body: await res.json() as Record<string, any> };
}
const challenge = (address: string) => post('/v1/wallet/challenge', { address });
async function sign(account: typeof merchant, c: any) {
  const { domain, types, message, primaryType } = c.typedData;
  const { EIP712Domain: _drop, ...rest } = types;
  return account.signTypedData({ domain, types: rest, primaryType, message: { ...message, issuedAtMs: BigInt(message.issuedAtMs), expiresAtMs: BigInt(message.expiresAtMs) } });
}
const exchange = (address: string, nonce: string, signature: string) => post('/v1/sessions/wallet', { address, nonce, signature });
const sessions = async () => Number((await w.db.prepare('SELECT count(*) AS n FROM viewer_sessions').first<{ n: number }>())!.n);

test('an allowlisted merchant wallet signs a server-composed challenge and receives a working session', async () => {
  const c = await challenge(merchant.address.toLowerCase());
  assert.equal(c.status, 200);
  assert.equal(c.body.typedData.message.audience, AUDIENCE, 'audience comes from Worker config');
  assert.equal(c.body.typedData.domain.name, 'Daidai wallet sign-in');
  assert.match(c.body.typedData.message.purpose, /no transaction/);
  const sig = await sign(merchant, c.body);
  const s = await exchange(merchant.address.toLowerCase(), c.body.nonce, sig);
  assert.equal(s.status, 200);
  assert.equal(s.body.kind, 'session');
  const list = await w.mf.dispatchFetch('http://127.0.0.1/v1/invoices', { headers: { ...await signRequest({ ...key, method: 'GET', path: '/v1/invoices', body: '', viewerToken: s.body.token, nowMs: Date.now(), nonce: randomNonce() }), [VIEWER_HEADER]: s.body.token } });
  assert.equal(list.status, 200);
  const row = await w.db.prepare('SELECT viewer_id, tenant_id FROM viewer_sessions WHERE token_sha256 = ?').bind(await sha256Hex(s.body.token)).first<Record<string, string>>();
  assert.equal(row?.viewer_id, merchant.address.toLowerCase(), 'session identity is the wallet address');
  assert.equal(row?.tenant_id, 't-' + merchant.address.toLowerCase().slice(2), 'each wallet is its own tenant');
  assert.ok(await w.db.prepare('SELECT 1 FROM product_merchants WHERE viewer = ?').bind(merchant.address.toLowerCase()).first(), 'merchant role granted');
});

test('a payer wallet gets a session but no merchant role', async () => {
  const c = await challenge(payer.address.toLowerCase());
  const s = await exchange(payer.address.toLowerCase(), c.body.nonce, await sign(payer, c.body));
  assert.equal(s.status, 200);
  assert.equal(await w.db.prepare('SELECT 1 FROM product_merchants WHERE viewer = ?').bind(payer.address.toLowerCase()).first(), null);
});

test('a proof is single use: replay is refused and exactly one session exists per proof', async () => {
  const before = await sessions();
  const c = await challenge(merchant.address.toLowerCase());
  const sig = await sign(merchant, c.body);
  const first = await exchange(merchant.address.toLowerCase(), c.body.nonce, sig);
  const again = await exchange(merchant.address.toLowerCase(), c.body.nonce, sig);
  assert.equal(first.status, 200);
  assert.equal(again.status, 403);
  assert.equal(await sessions(), before + 1);
});

test('concurrent exchanges of one proof yield exactly one session', async () => {
  const before = await sessions();
  const c = await challenge(merchant.address.toLowerCase());
  const sig = await sign(merchant, c.body);
  const results = await Promise.all(Array.from({ length: 6 }, () => exchange(merchant.address.toLowerCase(), c.body.nonce, sig)));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.equal(results.filter(r => r.status === 403).length, 5);
  assert.equal(await sessions(), before + 1);
});

test('a signature from another key is refused and does not consume the challenge', async () => {
  const c = await challenge(merchant.address.toLowerCase());
  const wrong = await exchange(merchant.address.toLowerCase(), c.body.nonce, await sign(attacker, c.body));
  assert.equal(wrong.status, 403);
  const right = await exchange(merchant.address.toLowerCase(), c.body.nonce, await sign(merchant, c.body));
  assert.equal(right.status, 200, 'the honest wallet can still complete');
});

test('a signature over a different audience, or a foreign domain, is refused', async () => {
  const c = await challenge(merchant.address.toLowerCase());
  const forged = structuredClone(c.body);
  forged.typedData.message.audience = 'https://evil.example';
  assert.equal((await exchange(merchant.address.toLowerCase(), c.body.nonce, await sign(merchant, forged))).status, 403);
  const foreignDomain = structuredClone(c.body);
  foreignDomain.typedData.domain.name = 'Daidai invoice authorization';
  assert.equal((await exchange(merchant.address.toLowerCase(), c.body.nonce, await sign(merchant, foreignDomain))).status, 403);
});

test('an expired challenge is refused even with a valid signature', async () => {
  const now = Date.now();
  const challengeRow = { address: merchant.address.toLowerCase(), audience: AUDIENCE, nonce: 'E'.repeat(43), issuedAtMs: now - 600_000, expiresAtMs: now - 300_000 };
  await w.db.prepare('INSERT INTO wallet_challenges (nonce_sha256, address, audience, issued_at_ms, expires_at_ms) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(challengeRow.nonce), challengeRow.address, challengeRow.audience, challengeRow.issuedAtMs, challengeRow.expiresAtMs).run();
  const t = walletSignInTypedData(challengeRow);
  const sig = await merchant.signTypedData({ domain: t.domain, types: t.types, primaryType: t.primaryType, message: t.message });
  assert.equal((await exchange(challengeRow.address, challengeRow.nonce, sig)).status, 403);
});

test('a wallet outside the pilot gets a well-formed challenge that can never be exchanged, and nothing is stored', async () => {
  const before = Number((await w.db.prepare('SELECT count(*) AS n FROM wallet_challenges').first<{ n: number }>())!.n);
  const c = await challenge(stranger.address.toLowerCase());
  assert.equal(c.status, 200, 'issuance is uniform: no allowlist oracle');
  assert.equal(Number((await w.db.prepare('SELECT count(*) AS n FROM wallet_challenges').first<{ n: number }>())!.n), before);
  assert.equal((await exchange(stranger.address.toLowerCase(), c.body.nonce, await sign(stranger, c.body))).status, 403);
});

test('revoking a wallet binding stops a pending proof; the binding itself is immutable', async () => {
  const other = privateKeyToAccount(generatePrivateKey());
  const address = other.address.toLowerCase();
  await addPilotWallet(w.db, { address, role: 'payer', nowMs: Date.now() });
  const c = await challenge(address);
  const sig = await sign(other, c.body);
  await w.db.prepare('UPDATE pilot_wallets SET revoked_at_ms = ? WHERE address = ?').bind(Date.now(), address).run();
  assert.equal((await exchange(address, c.body.nonce, sig)).status, 403);
  await assert.rejects(w.db.prepare("UPDATE pilot_wallets SET role = 'merchant' WHERE address = ?").bind(address).run(), /immutable/);
  await assert.rejects(w.db.prepare('UPDATE pilot_wallets SET revoked_at_ms = NULL WHERE address = ?').bind(address).run(), /final/);
  await assert.rejects(addPilotWallet(w.db, { address, role: 'payer', nowMs: Date.now() }), /revoked|differently/);
});

test('browser-origin requests and malformed bodies never reach the exchange', async () => {
  const c = await post('/v1/wallet/challenge', { address: merchant.address.toLowerCase() }, { origin: 'https://evil.example' });
  assert.equal(c.status, 401, 'any Origin header is refused (CORS-free service API)');
  assert.equal((await post('/v1/wallet/challenge', { address: 'not-an-address' })).status, 400);
  assert.equal((await post('/v1/sessions/wallet', { address: merchant.address.toLowerCase(), nonce: 'short', signature: '0x00' })).status, 400);
  assert.equal((await post('/v1/sessions/wallet', { address: merchant.address.toLowerCase(), nonce: 'N'.repeat(43), signature: '0x' + '1'.repeat(130), extra: 1 })).status, 400);
});

test('wrong chain id in the signed domain is refused', async () => {
  const c = await challenge(merchant.address.toLowerCase());
  const t = structuredClone(c.body);
  t.typedData.domain.chainId = 1;
  assert.equal((await exchange(merchant.address.toLowerCase(), c.body.nonce, await sign(merchant, t))).status, 403);
});
