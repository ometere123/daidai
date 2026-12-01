/**
 * Persistent agent decisions, tamper-evident by construction (shared by the Worker and by the public verification command).
 *
 * Each material decision the deterministic engine takes about an obligation is stored with the rule evaluated, the policy
 * inputs, the evidence source, the decision, the reason and the next permissible action. Records for one obligation form a
 * hash chain: every record commits to the hash of the previous one, so removing, reordering or editing any record is detectable
 * by anyone holding the records. The chain is NOT a signature and is not attributed to the registered agent key: it proves
 * internal consistency of the stored history, nothing more.
 */
import { createHash } from 'node:crypto';

export const GENESIS = '0'.repeat(64);

export type DecisionBody = Readonly<{
  tenantId: string; invoiceId: string; digest: string; attemptId: string | null;
  rule: string; decision: string; reason: string; nextAction: string;
  evidenceSource: string; inputs: Readonly<Record<string, string | number | boolean | null>>;
  observedAtMs: number; prevHash: string;
}>;
export type StoredDecision = DecisionBody & Readonly<{ seq: number; hash: string }>;

/** Fixed field order, so the hash never depends on JSON key order. */
export function hashDecision(b: DecisionBody): string {
  const inputs = Object.keys(b.inputs).sort().map(k => [k, b.inputs[k]]);
  return createHash('sha256').update(JSON.stringify([
    'daidai.decision.v1', b.tenantId, b.invoiceId, b.digest, b.attemptId, b.rule, b.decision, b.reason, b.nextAction,
    b.evidenceSource, inputs, b.observedAtMs, b.prevHash,
  ])).digest('hex');
}

export type ChainVerdict = Readonly<{ ok: true; length: number; tip: string }> | Readonly<{ ok: false; at: number; reason: string }>;

/** Verifies one obligation's records in order. Detects edits, deletions, insertions, reordering and a forked tip. */
export function verifyDecisionChain(rows: readonly StoredDecision[]): ChainVerdict {
  let prev = GENESIS;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.prevHash !== prev) return { ok: false, at: i, reason: 'previous hash does not match: a record was removed, inserted or reordered' };
    if (hashDecision(r) !== r.hash) return { ok: false, at: i, reason: 'record content does not match its hash: it was edited' };
    if (i > 0 && (r.invoiceId !== rows[0].invoiceId || r.tenantId !== rows[0].tenantId || r.digest !== rows[0].digest)) {
      return { ok: false, at: i, reason: 'record belongs to a different obligation or commitment' };
    }
    prev = r.hash;
  }
  return { ok: true, length: rows.length, tip: prev };
}
