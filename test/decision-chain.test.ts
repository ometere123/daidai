import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENESIS, hashDecision, verifyDecisionChain, type DecisionBody, type StoredDecision } from '../src/decision-chain.ts';

const base = { tenantId: 't', invoiceId: 'inv', digest: 'a'.repeat(64), attemptId: null, rule: 'r', decision: 'd', reason: 'because',
  nextAction: 'none', evidenceSource: 'fixture', observedAtMs: 1_800_000_000_000 };
function chain(n: number): StoredDecision[] {
  const rows: StoredDecision[] = [];
  let prevHash = GENESIS;
  for (let i = 0; i < n; i++) {
    const body: DecisionBody = { ...base, inputs: { i, flag: true, note: null }, prevHash };
    const hash = hashDecision(body);
    rows.push({ ...body, seq: i + 1, hash });
    prevHash = hash;
  }
  return rows;
}

test('an intact chain verifies and reports its tip', () => {
  const rows = chain(4);
  const v = verifyDecisionChain(rows);
  assert.deepEqual(v.ok && [v.length, v.tip], [4, rows[3].hash]);
  assert.deepEqual(verifyDecisionChain([]), { ok: true, length: 0, tip: GENESIS });
});

test('the hash does not depend on input key order', () => {
  const a = hashDecision({ ...base, inputs: { x: 1, y: 2 }, prevHash: GENESIS });
  const b = hashDecision({ ...base, inputs: { y: 2, x: 1 }, prevHash: GENESIS });
  assert.equal(a, b);
});

test('every kind of tampering is detected', () => {
  const rows = chain(4);
  assert.equal(verifyDecisionChain(rows.map((r, i) => i === 2 ? { ...r, reason: 'edited' } : r)).ok, false);
  assert.equal(verifyDecisionChain(rows.map((r, i) => i === 1 ? { ...r, inputs: { ...r.inputs, i: 99 } } : r)).ok, false);
  assert.equal(verifyDecisionChain(rows.filter((_, i) => i !== 1)).ok, false);
  assert.equal(verifyDecisionChain([rows[1], ...rows.filter((_, i) => i !== 1)]).ok, false);
  assert.equal(verifyDecisionChain([...rows, rows[1]]).ok, false);
  assert.equal(verifyDecisionChain(rows.map((r, i) => i === 3 ? { ...r, invoiceId: 'other' } : r)).ok, false);
});
