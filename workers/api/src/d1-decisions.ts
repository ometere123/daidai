/**
 * Persistent decision records on D1 (see src/decision-chain.ts). Append-only by trigger. An append is one conditional
 * statement that only succeeds if the chain tip is still the one the record was built on, so concurrent writers can never
 * fork a chain: the loser re-reads the tip and appends after the winner.
 */
import { GENESIS, hashDecision, type DecisionBody, type StoredDecision } from '../../../src/decision-chain.ts';
import type { D1Like } from './d1-schema.ts';

export const DECISION_SCHEMA_STATEMENTS: readonly string[] = Object.freeze([
  `CREATE TABLE IF NOT EXISTS agent_decisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, invoice_id TEXT NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  attempt_id TEXT, rule TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL, next_action TEXT NOT NULL,
  evidence_source TEXT NOT NULL, inputs TEXT NOT NULL CHECK (json_valid(inputs)), observed_at_ms INTEGER NOT NULL,
  prev_hash TEXT NOT NULL CHECK (length(prev_hash) = 64), hash TEXT NOT NULL UNIQUE CHECK (length(hash) = 64)
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS agent_decisions_one_successor ON agent_decisions (tenant_id, invoice_id, prev_hash)`,
  `CREATE INDEX IF NOT EXISTS agent_decisions_by_obligation ON agent_decisions (tenant_id, invoice_id, seq)`,
  `CREATE TRIGGER IF NOT EXISTS agent_decisions_no_update BEFORE UPDATE ON agent_decisions BEGIN SELECT RAISE(ABORT, 'decisions are immutable'); END`,
  `CREATE TRIGGER IF NOT EXISTS agent_decisions_no_delete BEFORE DELETE ON agent_decisions BEGIN SELECT RAISE(ABORT, 'decisions are retained'); END`,
]);

export type NewDecision = Omit<DecisionBody, 'prevHash'>;

const tipOf = async (db: D1Like, tenantId: string, invoiceId: string) =>
  (await db.prepare('SELECT hash FROM agent_decisions WHERE tenant_id = ? AND invoice_id = ? ORDER BY seq DESC LIMIT 1').bind(tenantId, invoiceId).first<{ hash: string }>())?.hash ?? GENESIS;

/** Appends one decision after the current tip. The unique (obligation, prev_hash) index makes a fork impossible. */
export async function recordDecision(db: D1Like, d: NewDecision): Promise<StoredDecision> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const prevHash = await tipOf(db, d.tenantId, d.invoiceId);
    const body: DecisionBody = { ...d, prevHash };
    const hash = hashDecision(body);
    try {
      await db.prepare(`INSERT INTO agent_decisions (tenant_id, invoice_id, digest, attempt_id, rule, decision, reason, next_action, evidence_source, inputs, observed_at_ms, prev_hash, hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(d.tenantId, d.invoiceId, d.digest, d.attemptId, d.rule, d.decision, d.reason, d.nextAction, d.evidenceSource,
          JSON.stringify(Object.fromEntries(Object.keys(d.inputs).sort().map(k => [k, d.inputs[k]]))), d.observedAtMs, prevHash, hash).run();
      const stored = await db.prepare('SELECT seq FROM agent_decisions WHERE hash = ?').bind(hash).first<{ seq: number }>();
      return Object.freeze({ ...body, seq: Number(stored?.seq ?? 0), hash });
    } catch (error) {
      if (!/UNIQUE constraint failed: agent_decisions/.test(String((error as Error)?.message ?? error))) throw error; // lost a race: re-read the tip
    }
  }
  throw Error('decision chain is contended; retry');
}

export async function listDecisions(db: D1Like, tenantId: string, invoiceId: string): Promise<StoredDecision[]> {
  const rows = await db.prepare(`SELECT seq, tenant_id, invoice_id, digest, attempt_id, rule, decision, reason, next_action, evidence_source, inputs, observed_at_ms, prev_hash, hash
    FROM agent_decisions WHERE tenant_id = ? AND invoice_id = ? ORDER BY seq`).bind(tenantId, invoiceId).all<Record<string, unknown>>();
  return rows.results.map(r => Object.freeze({
    seq: Number(r.seq), tenantId: String(r.tenant_id), invoiceId: String(r.invoice_id), digest: String(r.digest),
    attemptId: r.attempt_id === null ? null : String(r.attempt_id), rule: String(r.rule), decision: String(r.decision), reason: String(r.reason),
    nextAction: String(r.next_action), evidenceSource: String(r.evidence_source), inputs: JSON.parse(String(r.inputs)),
    observedAtMs: Number(r.observed_at_ms), prevHash: String(r.prev_hash), hash: String(r.hash),
  }));
}
