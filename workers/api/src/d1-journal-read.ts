/**
 * The READ and IMPORT half of the hosted obligation journal. This is the only journal code the product API (and therefore the
 * Worker bundle that serves requests) imports: it can import a signed agreement, derive an obligation's state and record
 * decisions. It cannot claim an operation, reserve a nonce, store an envelope, record a hash or verify a transaction: those
 * live in d1-journal.ts (D1ObligationJournal), which no request route imports while execution is disabled.
 */
import { createHash } from 'node:crypto';
import type { Hex } from 'viem';
import type { AttemptLineage, AttemptOperation, LineageEvent, NewAttempt } from '../../../src/attempt-lineage.ts';
import { verifyAuthorization, type SignedAuthorization } from '../../../src/authorization.ts';
import type { CeloReader } from '../../../src/celo.ts';
import { canonicalBlockReader, transactionVerifier, type Rpc } from '../../../src/chain-evidence.ts';
import { attest } from '../../../src/evidence-attestation.ts';
import { atomic, chain, check, commit, type Invoice } from '../../../src/invoice-core.ts';
import { deriveState, summary, type Inspection } from '../../../src/journal-core.ts';
import { isPreparedCandidate, reverifyConversion, reviewPayout, type Candidate, type PersistedConversion } from '../../../src/settlement-review.ts';
import { D1LineageWriter } from './d1-lineage.ts';
import { recordDecision, type NewDecision } from './d1-decisions.ts';
import type { D1Like } from './d1-schema.ts';

type Ports = Parameters<typeof reviewPayout>[3];
type Policy = Parameters<typeof reviewPayout>[4];
type Row = Record<string, unknown>;
const sha = (data: string) => createHash('sha256').update(data.toLowerCase()).digest('hex');
const envelopeOf = (tx: Readonly<{ chainId: number; to: string; data: string; value: string }>) =>
  ({ chainId: tx.chainId, to: tx.to.toLowerCase(), value: tx.value, dataSha256: sha(tx.data) });

export type ConfirmResult =
  | Readonly<{ kind: 'final'; hash: string; blockNumber: string }>
  | Readonly<{ kind: 'pending'; reason: string }>
  | Readonly<{ kind: 'unverified'; reason: string }>
  | Readonly<{ kind: 'unavailable'; reason: string }>
  | Readonly<{ kind: 'blocked'; reason: string }>;
export type ResumeResult =
  | Readonly<{ kind: 'payout-review'; candidate: Awaited<ReturnType<typeof reviewPayout>> }>
  | Readonly<{ kind: 'blocked'; reason: 'continuation-required' | 'conversion-not-reverified' | 'journal-inconsistent'; detail: string }>
  | Readonly<{ kind: 'not-resumable'; state: Inspection['state']; nextAction: Inspection['nextAction'] }>;

type Obligation = Readonly<{ tenantId: string; invoice: Invoice; digest: string; audience: string; signatures: SignedAuthorization }>;

export class D1ObligationReader {
  protected readonly db: D1Like;
  protected readonly clock: () => number;

  constructor(db: D1Like, opts: Readonly<{ clock: () => number }>) {
    this.db = db; this.clock = opts.clock;
  }

  /**
   * Persists one material decision for an obligation (hash-chained, append-only). A repeat of the same rule, decision and
   * attempt as the most recent record is not stored again, so polling cannot flood the history.
   */
  protected async decide(tenantId: string, invoiceId: string, digest: string, d: Pick<NewDecision, 'rule' | 'decision' | 'reason' | 'nextAction' | 'evidenceSource' | 'inputs'> & { attemptId?: string | null }) {
    const attemptId = d.attemptId ?? null;
    const last = await this.db.prepare('SELECT rule, decision, attempt_id FROM agent_decisions WHERE tenant_id = ? AND invoice_id = ? ORDER BY seq DESC LIMIT 1')
      .bind(tenantId, invoiceId).first<Row>();
    if (last && last.rule === d.rule && last.decision === d.decision && (last.attempt_id ?? null) === attemptId) return;
    await recordDecision(this.db, { tenantId, invoiceId, digest, attemptId, rule: d.rule, decision: d.decision, reason: d.reason,
      nextAction: d.nextAction, evidenceSource: d.evidenceSource, inputs: d.inputs, observedAtMs: this.clock() });
  }

  /** Imports the signed agreement once. One stable invoice id maps to exactly one commitment, in exactly one tenant. */
  async importAgreement(input: Readonly<{ tenantId: string; invoice: Invoice; origin: string; signatures: SignedAuthorization }>) {
    const { invoice, digest } = commit(input.invoice);
    const now = this.clock();
    await verifyAuthorization(invoice, digest, input.origin, input.signatures, now);
    const same = async () => {
      const e = await this.db.prepare('SELECT digest, tenant_id FROM obligations WHERE invoice_id = ?').bind(invoice.id).first<Row>();
      if (!e) return null;
      check(e.digest === digest && e.tenant_id === input.tenantId, 'invoice id is already bound to a different commitment');
      return { invoiceId: invoice.id, digest, created: false } as const;
    };
    const existing = await same();
    if (existing) return existing;
    try {
      await this.db.prepare(`INSERT INTO obligations (invoice_id, tenant_id, digest, invoice, audience, approval_sig, consent_sig, imported_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(invoice.id, input.tenantId, digest, JSON.stringify(invoice), input.origin,
        input.signatures.approval, input.signatures.consent, now).run();
    } catch (error) {
      const raced = await same(); // a concurrent import of the identical commitment is idempotent; anything else was refused above
      if (raced) return raced;
      throw error;
    }
    await this.decide(input.tenantId, invoice.id, digest, { rule: 'agreement-signed', decision: 'authorized',
      reason: 'invoice approval and recipient consent verified for this exact commitment', nextAction: 'prepare-conversion', evidenceSource: 'eip712-signatures',
      inputs: { amountAtomic: invoice.buyAmount, capAtomic: invoice.maxSell, taker: invoice.taker, recipient: invoice.recipient, expiresAtMs: invoice.expires } });
    return { invoiceId: invoice.id, digest, created: true } as const;
  }

  protected async obligation(tenantId: string, invoiceId: string): Promise<Obligation> {
    const r = await this.db.prepare('SELECT * FROM obligations WHERE invoice_id = ? AND tenant_id = ?').bind(invoiceId, tenantId).first<Row>();
    check(r, 'unknown obligation');
    const { invoice, digest } = commit(JSON.parse(String(r.invoice)));
    check(digest === r.digest && invoice.id === r.invoice_id, 'stored obligation does not match its commitment');
    return Object.freeze({ tenantId: String(r.tenant_id), invoice, digest, audience: String(r.audience),
      signatures: Object.freeze({ approval: String(r.approval_sig) as Hex, consent: String(r.consent_sig) as Hex }) });
  }

  protected async attempt(o: Obligation, operation: AttemptOperation): Promise<AttemptLineage | null> {
    const r = await this.db.prepare(`SELECT * FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND digest = ? AND operation = ?
      ORDER BY created_at_ms DESC, attempt_id DESC LIMIT 1`).bind(o.tenantId, o.invoice.id, o.digest, operation).first<Row>();
    if (!r) return null;
    const events = await this.db.prepare('SELECT seq, kind, at_ms, detail FROM attempt_events WHERE attempt_id = ? ORDER BY seq').bind(String(r.attempt_id)).all<Row>();
    const history = events.results.map(e => Object.freeze({ seq: Number(e.seq), kind: e.kind as LineageEvent['kind'], atMs: Number(e.at_ms), detail: Object.freeze(JSON.parse(String(e.detail))) }));
    return attest<AttemptLineage>({
      source: 'attempt-store', id: String(r.attempt_id), tenantId: String(r.tenant_id), invoiceId: String(r.invoice_id),
      digest: String(r.digest), operation: r.operation as AttemptOperation, lineage: r.lineage as 'recorded' | 'unresolved',
      recordedRevision: r.recorded_revision === null ? null : Number(r.recorded_revision),
      authorization: r.authorization === null ? null : Object.freeze(JSON.parse(String(r.authorization))),
      envelope: r.envelope === null ? null : Object.freeze(JSON.parse(String(r.envelope))),
      hash: r.hash === null ? null : String(r.hash), dispatch: r.dispatch as AttemptLineage['dispatch'],
      closed: r.closed === null ? null : r.closed as AttemptLineage['closed'], createdAtMs: Number(r.created_at_ms),
      history: Object.freeze(history),
    });
  }

  /** State is derived from persisted attempts only. Safe to call any number of times, from any isolate. */
  async inspect(tenantId: string, invoiceId: string): Promise<Inspection> {
    const o = await this.obligation(tenantId, invoiceId);
    const foreign = await this.db.prepare('SELECT count(*) AS n FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND digest <> ?')
      .bind(o.tenantId, o.invoice.id, o.digest).first<{ n: number }>();
    const conversion = summary(await this.attempt(o, 'conversion')), payout = summary(await this.attempt(o, 'payout'));
    const base = { invoiceId: o.invoice.id, digest: o.digest, conversion, payout };
    if (Number(foreign?.n ?? 0) > 0) return Object.freeze({ ...base, state: 'RECONCILIATION_REQUIRED', nextAction: 'escalate', reason: 'attempts exist under a different commitment for this invoice id' });
    return Object.freeze({ ...base, ...deriveState(conversion, payout) });
  }
}
