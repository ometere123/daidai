// H3: the hosted obligation journal on D1. The same lifecycle and the same invariants as test/m1-journal.test.ts (node:sqlite),
// run against a real (Miniflare) D1. Every "restart" disposes the runtime and opens a new one on the same persisted database
// with a new journal object, so nothing survives except what D1 stored. Chain data is a deterministic fixture: no network,
// no wallet, no signer, no transaction.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeAbiParameters, encodeFunctionData, erc20Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { authorizationMessage, verifyAuthorization } from '../../../src/authorization.ts';
import { cngn, chain, commit, reactor, usdt } from '../../../src/invoice-core.ts';
import { reviewConversion } from '../../../src/settlement-review.ts';
import { fillerAbi, orderAbi, preferredFiller, reactorAbi } from '../../../src/textile.ts';
import { feeLimits, origin, readFixture, transactionHash } from '../../../test/rpc-fixture.ts';
import { D1ObligationJournal } from '../src/d1-journal.ts';
import { listDecisions, recordDecision } from '../src/d1-decisions.ts';
import { verifyDecisionChain } from '../../../src/decision-chain.ts';
import { applySchema, type D1Like } from '../src/d1-schema.ts';
import { applyProductSchema } from '../src/product-schema.ts';
import { startWorker } from './fixtures.ts';

const addr = (digit: string) => ('0x' + digit.repeat(40)) as Hex;
const key = (digit: string) => ('0x' + digit.repeat(64)) as Hex;
const approver = privateKeyToAccount(key('1')), recipient = privateKeyToAccount(key('2'));
const taker = addr('3'), maker = addr('4'), payoutHash = key('5');
const now = 1_800_000_000_000, debit = 1_001_000n, target = 1_500_000_000n;
const terms = { id: 'h3-obligation', version: 1, nonce: '1'.repeat(32), source: 'fixture', chain, sell: usdt, buy: cngn,
  sellDecimals: 6, buyDecimals: 6, buyAmount: String(target), maxSell: '1100000', approver: approver.address,
  recipient: recipient.address, taker, expires: now + 600_000 };
const { invoice, digest } = commit(terms);
const policy = { code: 'celo_daidai_fixture', swap: feeLimits, payout: feeLimits };
const iso = (delta: number) => new Date(now + delta).toISOString();
const TENANT = 'tenant-a';

function quote() {
  const deadline = BigInt(now + 45_000) / 1000n;
  const order = encodeAbiParameters(orderAbi, [{ info: { reactor, swapper: maker, nonce: 1n, deadline, validator: preferredFiller,
    validation: encodeAbiParameters(fillerAbi, [[taker], deadline]) },
  input: { token: cngn, amount: target, maxAmount: target }, outputs: [{ token: usdt, amount: 1_000_000n, recipient: maker }] }]);
  return { data: { status: 'quoted', quote: { taker: taker as string, reactor, buyAmount: String(target), takerPays: String(debit),
    feeAmount: '1000', expiresAt: iso(40_000), orderDeadline: iso(45_000), latestOrderDeadline: iso(45_000) },
    transactions: {
      approval: { chainId: chain, to: usdt, value: '0', data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [reactor, debit] }) },
      swap: { chainId: chain, to: reactor, value: '0', data: encodeFunctionData({ abi: reactorAbi, functionName: 'execute', args: [{ order, sig: '0xabcd' }] }) },
    } } };
}

async function world(t: { after: (f: () => void | Promise<void>) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'daidai-h3-'));
  const runtimes: Awaited<ReturnType<typeof startWorker>>[] = [];
  const clock = { at: now };
  let schemaApplied = false;
  /** A new "process": a new runtime on the same persisted database and a new journal object. */
  const open = async () => {
    const rt = await startWorker({ keys: {}, persist: dir });
    runtimes.push(rt);
    if (!schemaApplied) { await applySchema(rt.db); await applyProductSchema(rt.db); schemaApplied = true; }
    return { db: rt.db as D1Like, journal: new D1ObligationJournal(rt.db as D1Like, { clock: () => clock.at }), stop: () => rt.mf.dispose() };
  };
  t.after(async () => {
    for (const rt of runtimes) { try { await rt.mf.dispose(); } catch { /* already stopped */ } }
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); }
    catch (e) { if (process.platform !== 'win32' || (e as NodeJS.ErrnoException).code !== 'EBUSY') throw e; }
  });
  const signatures = {
    approval: await approver.signTypedData(authorizationMessage(invoice, digest, 'invoice approval', origin)),
    consent: await recipient.signTypedData(authorizationMessage(invoice, digest, 'recipient consent', origin)),
  };
  const chainState = readFixture(taker, maker, target, debit);
  const funds = () => ({ chain, wallet: taker, sellToken: usdt, buyToken: cngn, spender: reactor, observedAt: clock.at,
    allowance: debit, usdt: 1_100_000n, cngn: target, native: 2n * feeLimits.totalWei });
  const ports = () => ({ clock: () => clock.at, balances: async () => funds(), reader: chainState.reader });
  return { open, signatures, chainState, ports, clock };
}
type World = Awaited<ReturnType<typeof world>>;
const ctx = (w: World) => ({ rpc: w.chainState.rpc, attributionCode: policy.code });

async function reviewed(w: World, j: D1ObligationJournal) {
  await j.importAgreement({ tenantId: TENANT, invoice, origin, signatures: w.signatures });
  const proof = await verifyAuthorization(invoice, digest, origin, w.signatures, w.clock.at);
  const review = await reviewConversion(invoice, proof, quote(), w.ports(), policy);
  assert.equal(review.kind, 'review');
  if (review.kind !== 'review') throw Error('no review');
  return review.candidate;
}
const count = async (db: D1Like, sql: string) => Number((await db.prepare(sql).first<{ n: number }>())!.n);

test('H3-1: import binds one stable invoice id to one commitment in one tenant; terms can never change', async t => {
  const w = await world(t); const { db, journal: j } = await w.open();
  assert.equal((await j.importAgreement({ tenantId: TENANT, invoice, origin, signatures: w.signatures })).created, true);
  assert.equal((await j.inspect(TENANT, invoice.id)).state, 'AUTHORISED');
  assert.equal((await j.importAgreement({ tenantId: TENANT, invoice, origin, signatures: w.signatures })).created, false);
  const raced = await Promise.all(Array.from({ length: 4 }, () => j.importAgreement({ tenantId: TENANT, invoice, origin, signatures: w.signatures })));
  assert.ok(raced.every(r => r.created === false));
  const { invoice: i2, digest: d2 } = commit({ ...terms, version: 2, buyAmount: String(target + 1n) });
  const sigs2 = { approval: await approver.signTypedData(authorizationMessage(i2, d2, 'invoice approval', origin)),
    consent: await recipient.signTypedData(authorizationMessage(i2, d2, 'recipient consent', origin)) };
  await assert.rejects(j.importAgreement({ tenantId: TENANT, invoice: i2, origin, signatures: sigs2 }), /different commitment/);
  await assert.rejects(j.importAgreement({ tenantId: 'tenant-b', invoice, origin, signatures: w.signatures }), /different commitment/);
  await assert.rejects(db.prepare("UPDATE obligations SET digest = ?").bind('a'.repeat(64)).run(), /immutable/);
  await assert.rejects(db.prepare('DELETE FROM obligations').run(), /retained/);
  const { invoice: i3, digest: d3 } = commit({ ...terms, id: 'h3-swapped', nonce: '2'.repeat(32) });
  await assert.rejects(j.importAgreement({ tenantId: TENANT, invoice: i3, origin, signatures: {
    approval: await recipient.signTypedData(authorizationMessage(i3, d3, 'invoice approval', origin)),
    consent: await approver.signTypedData(authorizationMessage(i3, d3, 'recipient consent', origin)) } }), /invalid approval or consent signature/);
});

test('H3-2: the claim commits attempt, nonce, event and exact calldata in one batch; a refused claim leaves nothing behind', async t => {
  const w = await world(t); const { db, journal: j } = await w.open();
  const candidate = await reviewed(w, j);
  // Occupy the reviewed wallet nonce with an unrelated attempt, so the nonce reservation inside the claim batch must fail.
  await db.batch([
    db.prepare(`INSERT INTO attempts (attempt_id, tenant_id, invoice_id, digest, recorded_revision, lineage, operation, created_at_ms, authorization, envelope, hash, dispatch, closed)
      VALUES ('other-1', 'tenant-z', 'inv-z', ?, 1, 'recorded', 'conversion', 1, ?, ?, NULL, 'claimed', NULL)`)
      .bind('c'.repeat(64), JSON.stringify({ digest: 'c'.repeat(64), approvalSigner: addr('a'), consentSigner: addr('b'), expiresAtMs: 2 }), JSON.stringify({ chainId: chain, to: reactor, dataSha256: 'd'.repeat(64), value: '0' })),
    db.prepare("INSERT INTO taker_nonces (chain_id, sender, nonce, attempt_id, reserved_at_ms) VALUES (?, ?, ?, 'other-1', 1)").bind(chain, taker, Number(BigInt(candidate.bounds.nonce))),
  ]);
  await assert.rejects(j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate }), /taker nonce already reserved/);
  assert.equal(await count(db, "SELECT count(*) AS n FROM attempts WHERE attempt_id = 'conv-1'"), 0, 'the attempt rolled back with the failed nonce reservation');
  assert.equal(await count(db, "SELECT count(*) AS n FROM reviewed_envelopes WHERE attempt_id = 'conv-1'"), 0);
  assert.equal(await count(db, "SELECT count(*) AS n FROM attempt_events WHERE attempt_id = 'conv-1'"), 0);
  assert.equal((await j.inspect(TENANT, invoice.id)).state, 'AUTHORISED', 'still claimable once the cause is gone');
  await db.batch([db.prepare("UPDATE attempts SET closed = NULL WHERE attempt_id = 'other-1'")]);
});

test('H3-3: a claim commits all four artefacts together and a repeated claim is refused; envelope and nonce are immutable', async t => {
  const w = await world(t); const { db, journal: j } = await w.open();
  const candidate = await reviewed(w, j);
  assert.equal(await j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate }), 'created');
  const env = await db.prepare('SELECT tx_data, tx_to, action FROM reviewed_envelopes WHERE attempt_id = ?').bind('conv-1').first<Record<string, string>>();
  assert.equal(env?.tx_data, candidate.tx.data);
  assert.equal(env?.action, 'swap');
  assert.equal(await count(db, 'SELECT count(*) AS n FROM taker_nonces'), 1);
  assert.equal(await count(db, "SELECT count(*) AS n FROM attempt_events WHERE attempt_id = 'conv-1' AND kind = 'claimed'"), 1);
  await assert.rejects(j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate }), /not permitted in state CONVERSION_CLAIMED/);
  await assert.rejects(j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-2', candidate }), /not permitted in state CONVERSION_CLAIMED/);
  await assert.rejects(db.prepare("UPDATE reviewed_envelopes SET tx_data = '0x00'").run(), /immutable/);
  await assert.rejects(db.prepare('DELETE FROM reviewed_envelopes').run(), /retained/);
  await assert.rejects(db.prepare('DELETE FROM taker_nonces').run(), /immutable/);
});

test('H3-4: concurrent claims for the same operation produce exactly one claim, one envelope and one nonce reservation', async t => {
  const w = await world(t); const { db, journal: j } = await w.open();
  const candidate = await reviewed(w, j);
  const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'race-' + i, candidate })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, 'exactly one claim wins');
  assert.equal(await count(db, 'SELECT count(*) AS n FROM attempts'), 1);
  assert.equal(await count(db, 'SELECT count(*) AS n FROM reviewed_envelopes'), 1);
  assert.equal(await count(db, 'SELECT count(*) AS n FROM taker_nonces'), 1);
  assert.equal(await count(db, "SELECT count(*) AS n FROM attempt_events WHERE kind = 'claimed'"), 1);
  assert.equal((await j.inspect(TENANT, invoice.id)).state, 'CONVERSION_CLAIMED');
});

test('H3-5: another tenant cannot see, inspect, claim or confirm the obligation', async t => {
  const w = await world(t); const { journal: j } = await w.open();
  const candidate = await reviewed(w, j);
  await assert.rejects(j.inspect('tenant-b', invoice.id), /unknown obligation/);
  await assert.rejects(j.claim('tenant-b', invoice.id, 'conversion', { attemptId: 'x-1', candidate }), /unknown obligation/);
  await assert.rejects(j.confirm('tenant-b', invoice.id, 'conversion', ctx(w)), /unknown obligation/);
  await assert.rejects(j.resume('tenant-b', invoice.id, w.ports(), policy), /unknown obligation/);
});

test('H3-6: a crash after the claim leaves a retained blocking claim; a fresh isolate cannot resend, and an unknown outcome blocks everything', async t => {
  const w = await world(t);
  const a = await w.open();
  const candidate = await reviewed(w, a.journal);
  await a.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate });
  await a.stop(); // the process dies between claim and wallet handoff
  const b = await w.open();
  const state = await b.journal.inspect(TENANT, invoice.id);
  assert.deepEqual([state.state, state.nextAction], ['CONVERSION_CLAIMED', 'reconcile-conversion']);
  await assert.rejects(b.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-2', candidate }), /not permitted/);
  await b.journal.recordUnknown('conv-1', 'wallet timed out');
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'CONVERSION_UNKNOWN');
  await assert.rejects(b.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-3', candidate }), /not permitted/);
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w))).kind, 'blocked', 'no hash: reconcile, never resend');
});

test('H3-7: a recorded hash is verified in a fresh isolate; not-final is pending, a wrong or short transaction never promotes', async t => {
  const w = await world(t);
  const a = await w.open();
  const candidate = await reviewed(w, a.journal);
  await a.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate });
  await a.journal.recordHandoff('conv-1', transactionHash);
  await a.stop();
  const b = await w.open();
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'CONVERSION_PENDING');
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w))).kind, 'unverified', 'no transaction on chain yet');
  w.chainState.mine(transactionHash, candidate.tx, taker, target - 1n); // short credit
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w))).kind, 'unverified');
  w.chainState.mine(transactionHash, candidate.tx, taker);
  const flaky = { ...ctx(w), rpc: async (m: string, p: readonly unknown[]) => { if (m === 'eth_getTransactionReceipt') throw Error('providers disagree'); return w.chainState.rpc(m, p); } };
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'conversion', flaky)).kind, 'unavailable');
  w.chainState.state.finalized = '0x1';
  assert.deepEqual(await b.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w)), { kind: 'pending', reason: 'transaction found but its block is not yet finalized' });
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'CONVERSION_PENDING');
  w.chainState.state.finalized = '0x3';
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w))).kind, 'final');
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'CONVERTED_UNPAID');
  await assert.rejects(b.db.prepare("UPDATE attempts SET dispatch = 'claimed' WHERE attempt_id = 'conv-1'").run(), /frozen/);
});

async function converted(w: World) {
  const a = await w.open();
  const candidate = await reviewed(w, a.journal);
  await a.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate });
  await a.journal.recordHandoff('conv-1', transactionHash);
  w.chainState.mine(transactionHash, candidate.tx, taker);
  assert.equal((await a.journal.confirm(TENANT, invoice.id, 'conversion', ctx(w))).kind, 'final');
  w.chainState.state.nonce = '0x1';
  await a.stop(); // the application stops while the payout is still outstanding
  return candidate;
}

test('H3-8 (interruption recovery): after a restart the journal re-verifies the conversion, offers only the payout, refuses a second conversion, and settles', async t => {
  const w = await world(t);
  const candidate = await converted(w);
  const b = await w.open();
  const s = await b.journal.inspect(TENANT, invoice.id);
  assert.deepEqual([s.state, s.nextAction], ['CONVERTED_UNPAID', 'prepare-payout']);
  await assert.rejects(b.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-again', candidate }), /not permitted in state CONVERTED_UNPAID/);
  w.chainState.calls.length = 0;
  w.chainState.state.payoutRecipient = invoice.recipient as Hex;
  const resumed = await b.journal.resume(TENANT, invoice.id, w.ports(), policy);
  assert.equal(resumed.kind, 'payout-review');
  if (resumed.kind !== 'payout-review') throw Error('no resume');
  assert.equal(resumed.candidate.action, 'payout');
  assert.equal(resumed.candidate.recipient, invoice.recipient);
  assert.equal(resumed.candidate.debit, 0n, 'a payout never debits USDt');
  assert(w.chainState.calls.includes('eth_getTransactionByHash'), 'the conversion was re-verified against the chain');
  assert.equal(w.chainState.calls.filter(m => m === 'eth_simulateV1').length, 1, 'only the payout was simulated; no conversion was prepared');
  assert(!w.chainState.calls.some(m => /send|sign/i.test(m)));
  assert.equal(await b.journal.claim(TENANT, invoice.id, 'payout', { attemptId: 'pay-1', candidate: resumed.candidate }), 'created');
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'PAYOUT_CLAIMED');
  await b.journal.recordHandoff('pay-1', payoutHash);
  w.chainState.mine(payoutHash, resumed.candidate.tx, invoice.recipient as Hex, target, '0x1');
  assert.equal((await b.journal.confirm(TENANT, invoice.id, 'payout', ctx(w))).kind, 'final');
  const done = await b.journal.inspect(TENANT, invoice.id);
  assert.deepEqual([done.state, done.nextAction], ['SETTLED', 'none']);
  assert.notEqual(done.conversion?.hash, done.payout?.hash);
  await assert.rejects(b.journal.claim(TENANT, invoice.id, 'payout', { attemptId: 'pay-2', candidate: resumed.candidate }), /not permitted in state SETTLED/);
});

test('H3-9: resume refuses when the chain no longer confirms the conversion, when calldata was tampered, or after the authorization expired', async t => {
  const w1 = await world(t);
  await converted(w1);
  const b = await w1.open();
  w1.chainState.state.payoutRecipient = invoice.recipient as Hex;
  w1.chainState.receipts.clear(); // a reorg, or a provider that has lost the receipt
  const gone = await b.journal.resume(TENANT, invoice.id, w1.ports(), policy);
  assert.deepEqual([gone.kind, gone.kind === 'blocked' ? gone.reason : ''], ['blocked', 'conversion-not-reverified']);
  assert.equal((await b.journal.inspect(TENANT, invoice.id)).state, 'CONVERTED_UNPAID', 'the journal is untouched; nothing was reset');

  const w2 = await world(t);
  await converted(w2);
  const c = await w2.open();
  await c.db.batch([c.db.prepare('DROP TRIGGER reviewed_envelopes_immutable'), c.db.prepare("UPDATE reviewed_envelopes SET tx_data = '0x00'")]);
  const tampered = await c.journal.resume(TENANT, invoice.id, w2.ports(), policy);
  assert.deepEqual([tampered.kind, tampered.kind === 'blocked' ? tampered.reason : ''], ['blocked', 'journal-inconsistent']);

  const w3 = await world(t);
  await converted(w3);
  const d = await w3.open();
  w3.clock.at = invoice.expires + 1;
  const late = await d.journal.resume(TENANT, invoice.id, w3.ports(), policy);
  assert.deepEqual([late.kind, late.kind === 'blocked' ? late.reason : ''], ['blocked', 'continuation-required']);
  // The expired authorization cannot even be turned into a new reviewed envelope, so conversion cannot be reopened.
  await assert.rejects(reviewed(w3, d.journal), /invalid authorization scope|expired/);
});

test('H3-10: every material step is persisted as a hash-chained decision, and the recovery journey reads back as a verifiable history', async t => {
  const w = await world(t);
  const candidate = await converted(w);
  const b = await w.open();
  await assert.rejects(b.journal.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-again', candidate }), /not permitted/);
  w.chainState.state.payoutRecipient = invoice.recipient as Hex;
  const resumed = await b.journal.resume(TENANT, invoice.id, w.ports(), policy);
  if (resumed.kind !== 'payout-review') throw Error('no resume');
  await b.journal.claim(TENANT, invoice.id, 'payout', { attemptId: 'pay-1', candidate: resumed.candidate });
  await b.journal.recordHandoff('pay-1', payoutHash);
  w.chainState.mine(payoutHash, resumed.candidate.tx, invoice.recipient as Hex, target, '0x1');
  await b.journal.confirm(TENANT, invoice.id, 'payout', ctx(w));
  const rows = await listDecisions(b.db, TENANT, invoice.id);
  assert.deepEqual(rows.map(r => r.rule + ':' + r.decision), [
    'agreement-signed:authorized', 'exact-output-and-cap:accepted', 'wallet-handoff:hash-recorded', 'conversion-finality:verified-final',
    'state-permits-operation:refused', 'resume-after-interruption:payout-permitted', 'exact-output-and-cap:accepted',
    'wallet-handoff:hash-recorded', 'payout-finality:verified-final', 'obligation-settlement:settled']);
  const verdict = verifyDecisionChain(rows);
  assert.deepEqual(verdict.ok && verdict.length, 10);
  assert.equal(rows[4].inputs.requested, 'conversion');
  assert.equal(rows[4].nextAction, 'prepare-payout', 'the refusal names the next permissible action');
  assert.equal(rows[1].inputs.capAtomic, '1100000');
  assert.equal(rows[0].digest, digest);
  assert.ok(rows.every(r => r.evidenceSource.length > 0 && r.reason.length > 0 && r.observedAtMs > 0));
});

test('H3-11: edited, removed, inserted or reordered decisions are detected; the table refuses updates and deletes; polling does not flood', async t => {
  const w = await world(t);
  const { db, journal: j } = await w.open();
  const candidate = await reviewed(w, j);
  await j.claim(TENANT, invoice.id, 'conversion', { attemptId: 'conv-1', candidate });
  await j.recordHandoff('conv-1', transactionHash);
  for (let i = 0; i < 3; i++) await j.confirm(TENANT, invoice.id, 'conversion', ctx(w)); // nothing on chain yet: 'unverified' every time
  const rows = await listDecisions(db, TENANT, invoice.id);
  assert.equal(rows.filter(r => r.decision === 'unverified').length, 1, 'repeat polls store one record');
  assert.equal(verifyDecisionChain(rows).ok, true);
  const edited = verifyDecisionChain(rows.map((r, i) => i === 1 ? { ...r, reason: 'edited after the fact' } : r));
  assert.equal(!edited.ok && edited.at, 1);
  assert.equal(verifyDecisionChain(rows.filter((_, i) => i !== 1)).ok, false, 'a removed record breaks the chain');
  assert.equal(verifyDecisionChain([rows[0], rows[2], rows[1], ...rows.slice(3)]).ok, false, 'reordering breaks the chain');
  assert.equal(verifyDecisionChain([rows[0], { ...rows[1], digest: 'f'.repeat(64) }, ...rows.slice(2)]).ok, false);
  await assert.rejects(db.prepare("UPDATE agent_decisions SET decision = 'accepted'").run(), /immutable/);
  await assert.rejects(db.prepare('DELETE FROM agent_decisions').run(), /retained/);
});

test('H3-12: concurrent appends never fork a decision chain', async t => {
  const w = await world(t);
  const { db } = await w.open();
  const base = { tenantId: TENANT, invoiceId: 'chain-test', digest: 'a'.repeat(64), attemptId: null, rule: 'r', decision: 'd', reason: 'x', nextAction: 'none', evidenceSource: 's', observedAtMs: now };
  await Promise.all(Array.from({ length: 6 }, (_, i) => recordDecision(db, { ...base, inputs: { i } })));
  const rows = await listDecisions(db, TENANT, 'chain-test');
  assert.equal(rows.length, 6);
  assert.equal(verifyDecisionChain(rows).ok, true);
  assert.equal(new Set(rows.map(r => r.prevHash)).size, 6, 'every record has a distinct predecessor');
});
