/**
 * Storage-independent journal definitions (shared by the node:sqlite qualification journal and the hosted D1 journal):
 * the additive schema, the state vocabulary and the pure state derivation. No node-only imports, so it loads in a Worker.
 */
import type { AttemptLineage } from './attempt-lineage.ts';

export const JOURNAL_SCHEMA_STATEMENTS: readonly string[] = Object.freeze([
  `CREATE TABLE IF NOT EXISTS obligations (
  invoice_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  invoice TEXT NOT NULL, audience TEXT NOT NULL, approval_sig TEXT NOT NULL, consent_sig TEXT NOT NULL,
  imported_at_ms INTEGER NOT NULL
)`,
  `CREATE TRIGGER IF NOT EXISTS obligations_immutable BEFORE UPDATE ON obligations
  BEGIN SELECT RAISE(ABORT, 'obligations are immutable'); END`,
  `CREATE TRIGGER IF NOT EXISTS obligations_no_delete BEFORE DELETE ON obligations
  BEGIN SELECT RAISE(ABORT, 'obligations are retained'); END`,
  `CREATE TABLE IF NOT EXISTS reviewed_envelopes (
  attempt_id TEXT PRIMARY KEY REFERENCES attempts (attempt_id),
  action TEXT NOT NULL CHECK (action IN ('swap', 'payout')),
  sender TEXT NOT NULL, recipient TEXT NOT NULL, buy_token TEXT NOT NULL, sell_token TEXT NOT NULL,
  amount TEXT NOT NULL, debit TEXT NOT NULL,
  tx_to TEXT NOT NULL, tx_data TEXT NOT NULL, tx_value TEXT NOT NULL, chain_id INTEGER NOT NULL,
  bounds TEXT NOT NULL, reviewed_at_ms INTEGER NOT NULL
)`,
  `CREATE TRIGGER IF NOT EXISTS reviewed_envelopes_immutable BEFORE UPDATE ON reviewed_envelopes
  BEGIN SELECT RAISE(ABORT, 'reviewed envelopes are immutable'); END`,
  `CREATE TRIGGER IF NOT EXISTS reviewed_envelopes_no_delete BEFORE DELETE ON reviewed_envelopes
  BEGIN SELECT RAISE(ABORT, 'reviewed envelopes are retained'); END`,
]);

export type JournalState =
  | 'AUTHORISED' | 'CONVERSION_CLAIMED' | 'CONVERSION_PENDING' | 'CONVERSION_UNKNOWN' | 'CONVERTED_UNPAID'
  | 'PAYOUT_CLAIMED' | 'PAYOUT_PENDING' | 'PAYOUT_UNKNOWN' | 'SETTLED' | 'RECONCILIATION_REQUIRED';
/** The only things a caller may do next. 'reconcile-*' means: investigate, never send again. */
export type NextAction =
  | 'prepare-conversion' | 'verify-conversion' | 'reconcile-conversion'
  | 'prepare-payout' | 'verify-payout' | 'reconcile-payout' | 'none' | 'escalate';
export type AttemptSummary = Readonly<{ id: string; dispatch: AttemptLineage['dispatch']; hash: string | null; closed: AttemptLineage['closed']; createdAtMs: number }>;
export type Inspection = Readonly<{
  invoiceId: string; digest: string; state: JournalState; nextAction: NextAction; reason: string;
  conversion: AttemptSummary | null; payout: AttemptSummary | null;
}>;

export const summary = (a: AttemptLineage | null): AttemptSummary | null =>
  a && Object.freeze({ id: a.id, dispatch: a.dispatch, hash: a.hash, closed: a.closed, createdAtMs: a.createdAtMs });

/**
 * Pure. An attempt that was claimed but has no hash may or may not have reached the wallet, so it is treated as unknown:
 * the next action is to reconcile, never to send. A payout can only exist after a verified-final conversion.
 */
export function deriveState(conversion: AttemptSummary | null, payout: AttemptSummary | null):
    Pick<Inspection, 'state' | 'nextAction' | 'reason'> {
  const final = (a: AttemptSummary | null) => a?.closed === 'verified-final';
  if (payout) {
    if (!final(conversion)) return { state: 'RECONCILIATION_REQUIRED', nextAction: 'escalate', reason: 'a payout exists without a finalized conversion' };
    if (final(payout)) return { state: 'SETTLED', nextAction: 'none', reason: 'conversion and payout are both finalized' };
    if (payout.dispatch === 'outcome-unknown') return { state: 'PAYOUT_UNKNOWN', nextAction: 'reconcile-payout', reason: 'payout outcome unknown; do not resend' };
    if (payout.hash) return { state: 'PAYOUT_PENDING', nextAction: 'verify-payout', reason: 'payout hash recorded, finality not yet verified' };
    return { state: 'PAYOUT_CLAIMED', nextAction: 'reconcile-payout', reason: 'payout claimed without a hash; it may have been sent, do not resend' };
  }
  if (conversion) {
    if (final(conversion)) return { state: 'CONVERTED_UNPAID', nextAction: 'prepare-payout', reason: 'conversion finalized; only the payout remains' };
    if (conversion.dispatch === 'outcome-unknown') return { state: 'CONVERSION_UNKNOWN', nextAction: 'reconcile-conversion', reason: 'conversion outcome unknown; do not resend' };
    if (conversion.hash) return { state: 'CONVERSION_PENDING', nextAction: 'verify-conversion', reason: 'conversion hash recorded, finality not yet verified' };
    return { state: 'CONVERSION_CLAIMED', nextAction: 'reconcile-conversion', reason: 'conversion claimed without a hash; it may have been sent, do not resend' };
  }
  return { state: 'AUTHORISED', nextAction: 'prepare-conversion', reason: 'signed agreement imported; nothing claimed' };
}
