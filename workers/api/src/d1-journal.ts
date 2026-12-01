/**
 * The hosted obligation journal (H3): the same financial lifecycle as src/obligation-journal.ts, on Cloudflare D1.
 *
 * One journal logic, two storage adapters. The vocabulary and pure state derivation come from src/journal-core.ts, the
 * schema is the shared additive journal schema, and the invariants come from the same SQLite triggers.
 *
 * D1 has no interactive transactions, so every invariant-bearing write is ONE db.batch (atomic, all or nothing) whose
 * statements are themselves conditional. In particular a claim inserts the attempt, its event, the taker-nonce reservation
 * and the exact reviewed calldata in a single batch: a claim cannot exist without its envelope, and a failed nonce
 * reservation rolls the attempt back. Pre-checks in JavaScript are advisory; the conditional SQL and triggers are the
 * authority, so concurrent requests cannot claim or dispatch the same operation twice.
 *
 * Every method is scoped by tenant: an obligation of another tenant is indistinguishable from an unknown one.
 * This class never dispatches and holds no wallet or signer. Chain reads go through an injected, read-only transport.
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

export class D1ObligationJournal {
  readonly #db: D1Like;
  readonly #writer: D1LineageWriter;
  readonly #clock: () => number;

  constructor(db: D1Like, opts: Readonly<{ clock: () => number }>) {
    this.#db = db; this.#writer = new D1LineageWriter(db); this.#clock = opts.clock;
  }

  /**
   * Persists one material decision for an obligation (hash-chained, append-only). A repeat of the same rule, decision and
   * attempt as the most recent record is not stored again, so polling cannot flood the history.
   */
  async #decide(tenantId: string, invoiceId: string, digest: string, d: Pick<NewDecision, 'rule' | 'decision' | 'reason' | 'nextAction' | 'evidenceSource' | 'inputs'> & { attemptId?: string | null }) {
    const attemptId = d.attemptId ?? null;
    const last = await this.#db.prepare('SELECT rule, decision, attempt_id FROM agent_decisions WHERE tenant_id = ? AND invoice_id = ? ORDER BY seq DESC LIMIT 1')
      .bind(tenantId, invoiceId).first<Row>();
    if (last && last.rule === d.rule && last.decision === d.decision && (last.attempt_id ?? null) === attemptId) return;
    await recordDecision(this.#db, { tenantId, invoiceId, digest, attemptId, rule: d.rule, decision: d.decision, reason: d.reason,
      nextAction: d.nextAction, evidenceSource: d.evidenceSource, inputs: d.inputs, observedAtMs: this.#clock() });
  }

  /** Imports the signed agreement once. One stable invoice id maps to exactly one commitment, in exactly one tenant. */
  async importAgreement(input: Readonly<{ tenantId: string; invoice: Invoice; origin: string; signatures: SignedAuthorization }>) {
    const { invoice, digest } = commit(input.invoice);
    const now = this.#clock();
    await verifyAuthorization(invoice, digest, input.origin, input.signatures, now);
    const same = async () => {
      const e = await this.#db.prepare('SELECT digest, tenant_id FROM obligations WHERE invoice_id = ?').bind(invoice.id).first<Row>();
      if (!e) return null;
      check(e.digest === digest && e.tenant_id === input.tenantId, 'invoice id is already bound to a different commitment');
      return { invoiceId: invoice.id, digest, created: false } as const;
    };
    const existing = await same();
    if (existing) return existing;
    try {
      await this.#db.prepare(`INSERT INTO obligations (invoice_id, tenant_id, digest, invoice, audience, approval_sig, consent_sig, imported_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(invoice.id, input.tenantId, digest, JSON.stringify(invoice), input.origin,
        input.signatures.approval, input.signatures.consent, now).run();
    } catch (error) {
      const raced = await same(); // a concurrent import of the identical commitment is idempotent; anything else was refused above
      if (raced) return raced;
      throw error;
    }
    await this.#decide(input.tenantId, invoice.id, digest, { rule: 'agreement-signed', decision: 'authorized',
      reason: 'invoice approval and recipient consent verified for this exact commitment', nextAction: 'prepare-conversion', evidenceSource: 'eip712-signatures',
      inputs: { amountAtomic: invoice.buyAmount, capAtomic: invoice.maxSell, taker: invoice.taker, recipient: invoice.recipient, expiresAtMs: invoice.expires } });
    return { invoiceId: invoice.id, digest, created: true } as const;
  }

  async #obligation(tenantId: string, invoiceId: string): Promise<Obligation> {
    const r = await this.#db.prepare('SELECT * FROM obligations WHERE invoice_id = ? AND tenant_id = ?').bind(invoiceId, tenantId).first<Row>();
    check(r, 'unknown obligation');
    const { invoice, digest } = commit(JSON.parse(String(r.invoice)));
    check(digest === r.digest && invoice.id === r.invoice_id, 'stored obligation does not match its commitment');
    return Object.freeze({ tenantId: String(r.tenant_id), invoice, digest, audience: String(r.audience),
      signatures: Object.freeze({ approval: String(r.approval_sig) as Hex, consent: String(r.consent_sig) as Hex }) });
  }

  async #attempt(o: Obligation, operation: AttemptOperation): Promise<AttemptLineage | null> {
    const r = await this.#db.prepare(`SELECT * FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND digest = ? AND operation = ?
      ORDER BY created_at_ms DESC, attempt_id DESC LIMIT 1`).bind(o.tenantId, o.invoice.id, o.digest, operation).first<Row>();
    if (!r) return null;
    const events = await this.#db.prepare('SELECT seq, kind, at_ms, detail FROM attempt_events WHERE attempt_id = ? ORDER BY seq').bind(String(r.attempt_id)).all<Row>();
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
    const o = await this.#obligation(tenantId, invoiceId);
    const foreign = await this.#db.prepare('SELECT count(*) AS n FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND digest <> ?')
      .bind(o.tenantId, o.invoice.id, o.digest).first<{ n: number }>();
    const conversion = summary(await this.#attempt(o, 'conversion')), payout = summary(await this.#attempt(o, 'payout'));
    const base = { invoiceId: o.invoice.id, digest: o.digest, conversion, payout };
    if (Number(foreign?.n ?? 0) > 0) return Object.freeze({ ...base, state: 'RECONCILIATION_REQUIRED', nextAction: 'escalate', reason: 'attempts exist under a different commitment for this invoice id' });
    return Object.freeze({ ...base, ...deriveState(conversion, payout) });
  }

  /**
   * Claims one operation in a single atomic batch (attempt, event, taker-nonce reservation, reviewed envelope), before any
   * wallet handoff. Throws when anything refuses; a refused claim leaves nothing behind. A repeated claim is refused.
   */
  async claim(tenantId: string, invoiceId: string, operation: AttemptOperation, input: Readonly<{ attemptId: string; candidate: Candidate; notAfterMs?: number }>) {
    const o = await this.#obligation(tenantId, invoiceId);
    const c = input.candidate, now = this.#clock();
    check(isPreparedCandidate(c), 'only a reviewed and simulated envelope can be claimed');
    check(c.digest === o.digest && c.sender === o.invoice.taker && c.tx.chainId === chain, 'candidate does not belong to this obligation');
    check(c.action === (operation === 'conversion' ? 'swap' : 'payout'), 'candidate does not match the operation');
    check(now < o.invoice.expires && (input.notAfterMs === undefined || now < input.notAfterMs), 'authorization or quote expired');
    const permitted = operation === 'conversion' ? 'prepare-conversion' : 'prepare-payout';
    const state = await this.#inspectLoaded(o);
    if (state.nextAction !== permitted) {
      await this.#decide(o.tenantId, o.invoice.id, o.digest, { rule: 'state-permits-operation', decision: 'refused', reason: state.reason,
        nextAction: state.nextAction, evidenceSource: 'journal-state', inputs: { requested: operation, state: state.state } });
      throw Error(`operation not permitted in state ${state.state}`);
    }
    const nonce = Number(BigInt(c.bounds.nonce));
    check(Number.isSafeInteger(nonce) && nonce >= 0, 'invalid reviewed nonce');
    const id = input.attemptId;
    check(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id), 'invalid attempt id');
    const attempt: NewAttempt = {
      attemptId: id, tenantId: o.tenantId, invoiceId: o.invoice.id, digest: o.digest, recordedRevision: o.invoice.version, operation, createdAtMs: now,
      authorization: { digest: o.digest, approvalSigner: o.invoice.approver, consentSigner: o.invoice.recipient, expiresAtMs: o.invoice.expires },
      envelope: envelopeOf(c.tx),
    };
    const precondition = operation === 'conversion'
      ? `NOT EXISTS (SELECT 1 FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND operation = 'payout')`
      : `EXISTS (SELECT 1 FROM attempts WHERE tenant_id = ? AND invoice_id = ? AND digest = ? AND operation = 'conversion' AND closed = 'verified-final')`;
    const precondArgs = operation === 'conversion' ? [o.tenantId, o.invoice.id] : [o.tenantId, o.invoice.id, o.digest];
    const db = this.#db;
    try {
      await db.batch([
        db.prepare(`INSERT INTO attempts (attempt_id, tenant_id, invoice_id, digest, recorded_revision, lineage, operation, created_at_ms, authorization, envelope, hash, dispatch, closed)
          SELECT ?, ?, ?, ?, ?, 'recorded', ?, ?, ?, ?, NULL, 'claimed', NULL
          WHERE EXISTS (SELECT 1 FROM obligations WHERE invoice_id = ? AND tenant_id = ? AND digest = ?) AND ${precondition}`)
          .bind(id, o.tenantId, o.invoice.id, o.digest, o.invoice.version, operation, now, JSON.stringify(attempt.authorization), JSON.stringify(attempt.envelope),
            o.invoice.id, o.tenantId, o.digest, ...precondArgs),
        db.prepare(`INSERT INTO taker_nonces (chain_id, sender, nonce, attempt_id, reserved_at_ms)
          SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM attempts WHERE attempt_id = ?)`).bind(chain, o.invoice.taker, nonce, id, now, id),
        db.prepare(`INSERT INTO reviewed_envelopes (attempt_id, action, sender, recipient, buy_token, sell_token, amount, debit, tx_to, tx_data, tx_value, chain_id, bounds, reviewed_at_ms)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM attempts WHERE attempt_id = ?)`)
          .bind(id, c.action, c.sender, c.recipient, c.buyToken, c.sellToken, c.amount.toString(), c.debit.toString(), c.tx.to.toLowerCase(), c.tx.data, c.tx.value, c.tx.chainId,
            JSON.stringify(c.bounds), now, id),
        db.prepare(`INSERT INTO attempt_events (attempt_id, kind, at_ms, detail) SELECT ?, 'claimed', ?, ? WHERE EXISTS (SELECT 1 FROM attempts WHERE attempt_id = ?)`)
          .bind(id, now, JSON.stringify({ recordedRevision: o.invoice.version, nonce }), id),
      ]);
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (/taker nonce already reserved|UNIQUE constraint failed: taker_nonces/.test(message)) throw Error('taker nonce already reserved');
      if (/already finalized/.test(message)) throw Error('this operation is already finalized');
      if (/UNIQUE constraint failed: attempts|already open/.test(message)) throw Error('an attempt for this operation is already open');
      throw error;
    }
    // The conditional inserts are no-ops when the precondition no longer held: prove the whole claim exists, or refuse.
    const stored = await db.prepare(`SELECT a.attempt_id FROM attempts a JOIN reviewed_envelopes e ON e.attempt_id = a.attempt_id
      JOIN taker_nonces n ON n.attempt_id = a.attempt_id WHERE a.attempt_id = ?`).bind(id).first();
    check(stored, 'claim refused: the operation is not permitted in the current state');
    await this.#decide(o.tenantId, o.invoice.id, o.digest, { rule: 'exact-output-and-cap', decision: 'accepted', attemptId: id,
      reason: 'the reviewed and simulated envelope delivers the exact amount within the authorized cap and was claimed before any wallet handoff',
      nextAction: 'record-handoff', evidenceSource: 'reviewed-envelope',
      inputs: { operation, amountAtomic: c.amount.toString(), debitAtomic: c.debit.toString(), capAtomic: atomic(o.invoice.maxSell).toString(), nonce } });
    return 'created' as const;
  }

  /** The owner's wallet returned a hash. Recorded once; a different hash for the same attempt is refused by a trigger. */
  async recordHandoff(attemptId: string, hash: Hex) {
    await this.#writer.recordHash(attemptId, hash, this.#clock());
    await this.#decideForAttempt(attemptId, { rule: 'wallet-handoff', decision: 'hash-recorded', reason: 'the wallet returned a transaction hash for the claimed envelope; finality is not yet verified',
      evidenceSource: 'wallet-response', inputs: { hash } }, op => `verify-${op}`);
  }
  async #decideForAttempt(attemptId: string, d: Pick<NewDecision, 'rule' | 'decision' | 'reason' | 'evidenceSource' | 'inputs'>, next: (operation: string) => string) {
    const a = await this.#db.prepare('SELECT tenant_id, invoice_id, digest, operation FROM attempts WHERE attempt_id = ?').bind(attemptId).first<Row>();
    if (!a) return;
    await this.#decide(String(a.tenant_id), String(a.invoice_id), String(a.digest), { ...d, attemptId, nextAction: next(String(a.operation)), inputs: { ...d.inputs, operation: String(a.operation) } });
  }
  /** Wallet error, timeout or crash after handoff. Keeps the claim, blocks everything, asks for reconciliation. */
  async recordUnknown(attemptId: string, note: string) {
    await this.#writer.recordOutcomeUnknown(attemptId, this.#clock(), note);
    await this.#decideForAttempt(attemptId, { rule: 'outcome-unknown', decision: 'reconciliation-required', reason: 'the wallet or network outcome is unknown; nothing may be sent again until reconciled',
      evidenceSource: 'wallet-or-network', inputs: { note: String(note).slice(0, 120) } }, op => `reconcile-${op}`);
  }

  /**
   * Independently verifies a recorded hash through the injected transport (production: a quorum of independent providers, so
   * disagreement throws and nothing is promoted), and only a matching, canonical, finalized transaction closes the attempt.
   */
  async confirm(tenantId: string, invoiceId: string, operation: AttemptOperation, ctx: Readonly<{ rpc: Rpc; attributionCode: string }>): Promise<ConfirmResult> {
    const result = await this.#confirm(tenantId, invoiceId, operation, ctx);
    const o = await this.#obligation(tenantId, invoiceId);
    const attemptId = (await this.#attempt(o, operation))?.id ?? null;
    const base = { attemptId, evidenceSource: 'independent-chain-reader' };
    const verify = `verify-${operation}`, reconcile = `reconcile-${operation}`;
    const rule = `${operation}-finality`;
    if (result.kind === 'final') {
      await this.#decide(o.tenantId, o.invoice.id, o.digest, { ...base, rule, decision: 'verified-final', reason: 'a matching successful transaction is in a canonical, finalized block and moved exactly the reviewed amounts',
        nextAction: operation === 'conversion' ? 'prepare-payout' : 'none', inputs: { operation, hash: result.hash } });
      if (operation === 'payout') {
        await this.#decide(o.tenantId, o.invoice.id, o.digest, { ...base, rule: 'obligation-settlement', decision: 'settled',
          reason: 'conversion and recipient payout are both independently finalized', nextAction: 'none', inputs: { operation } });
      }
    } else {
      const map = { pending: ['pending', verify], unverified: ['unverified', reconcile], unavailable: ['evidence-unavailable', verify], blocked: ['blocked', reconcile] } as const;
      const [decision, nextAction] = map[result.kind];
      await this.#decide(o.tenantId, o.invoice.id, o.digest, { ...base, rule, decision, reason: result.reason, nextAction, inputs: { operation } });
    }
    return result;
  }

  async #confirm(tenantId: string, invoiceId: string, operation: AttemptOperation, ctx: Readonly<{ rpc: Rpc; attributionCode: string }>): Promise<ConfirmResult> {
    const o = await this.#obligation(tenantId, invoiceId);
    const attempt = await this.#attempt(o, operation);
    if (!attempt) return { kind: 'blocked', reason: 'no attempt exists for this operation' };
    if (attempt.closed === 'verified-final' && attempt.hash) return { kind: 'final', hash: attempt.hash, blockNumber: 'recorded' };
    if (!attempt.hash) return { kind: 'blocked', reason: 'no transaction hash recorded; reconcile manually and do not resend' };
    let tx, canonical;
    try {
      tx = await transactionVerifier(ctx.rpc, ctx.attributionCode, this.#clock)(attempt, o.invoice);
      if (!tx) {
        await this.#writer.appendVerification(attempt.id, this.#clock(), 'not-found', 'journal-verifier');
        return { kind: 'unverified', reason: 'the chain does not show a matching successful transaction for the recorded hash' };
      }
      canonical = await canonicalBlockReader(ctx.rpc, this.#clock)(chain, tx.blockNumber);
    } catch (error) {
      return { kind: 'unavailable', reason: `evidence unavailable or providers disagree: ${String((error as Error).message).slice(0, 120)}` };
    }
    if (!canonical || BigInt(canonical.finalizedBlockNumber) < BigInt(canonical.blockNumber)) {
      await this.#writer.appendVerification(attempt.id, this.#clock(), 'not-final', 'journal-verifier');
      return { kind: 'pending', reason: 'transaction found but its block is not yet finalized' };
    }
    await this.#writer.recordVerifiedFinal(attempt.id, tx, canonical, this.#clock());
    await this.#writer.close(attempt.id, 'verified-final', this.#clock(), 'journal');
    return { kind: 'final', hash: attempt.hash, blockNumber: tx.blockNumber };
  }

  async #inspectLoaded(o: Obligation): Promise<Inspection> { return this.inspect(o.tenantId, o.invoice.id); }

  async #persistedConversion(o: Obligation, attempt: AttemptLineage): Promise<PersistedConversion> {
    const bad = (why: string): never => { throw Error(`persisted conversion is inconsistent: ${why}`); };
    const r = await this.#db.prepare('SELECT * FROM reviewed_envelopes WHERE attempt_id = ?').bind(attempt.id).first<Row>();
    if (!r || !attempt.envelope || !attempt.hash || attempt.closed !== 'verified-final' || attempt.digest !== o.digest) bad('missing envelope, hash or finality');
    const env = attempt.envelope!, row = r!;
    const data = String(row.tx_data), to = String(row.tx_to);
    if (row.action !== 'swap' || Number(row.chain_id) !== chain || env.chainId !== chain) bad('action or chain');
    if (sha(data) !== env.dataSha256 || to !== env.to || String(row.tx_value) !== env.value) bad('calldata does not match the claimed envelope');
    if (String(row.sender) !== o.invoice.taker || String(row.buy_token) !== o.invoice.buy || String(row.sell_token) !== o.invoice.sell) bad('parties or tokens');
    if (String(row.amount) !== atomic(o.invoice.buyAmount).toString() || BigInt(String(row.debit)) > atomic(o.invoice.maxSell)) bad('amounts');
    const bounds = JSON.parse(String(row.bounds)) as PersistedConversion['bounds'];
    const held = await this.#db.prepare('SELECT chain_id, sender, nonce FROM taker_nonces WHERE attempt_id = ?').bind(attempt.id).first<{ chain_id: number; sender: string; nonce: number }>();
    if (!held || held.sender !== o.invoice.taker || held.chain_id !== chain || BigInt(bounds.nonce) !== BigInt(held.nonce)) bad('nonce reservation');
    return Object.freeze({
      digest: o.digest, hash: attempt.hash as Hex, sender: String(row.sender), recipient: String(row.recipient),
      buyToken: String(row.buy_token), sellToken: String(row.sell_token), amount: BigInt(String(row.amount)), debit: BigInt(String(row.debit)),
      tx: Object.freeze({ to, data: data as Hex, chainId: chain, value: String(row.tx_value) }), bounds: Object.freeze(bounds),
    });
  }

  /**
   * Safe resume. Allowed only when a conversion is already finalized in the journal. In a fresh isolate it rebuilds the
   * authorization certificate from stored signatures, re-verifies the persisted conversion against the chain, and only then
   * prepares the PAYOUT review. It never prepares, quotes or simulates a conversion.
   */
  async resume(tenantId: string, invoiceId: string, ports: Ports, policy: Policy): Promise<ResumeResult> {
    const result = await this.#resume(tenantId, invoiceId, ports, policy);
    if (result.kind === 'not-resumable') return result;
    const o = await this.#obligation(tenantId, invoiceId);
    const attemptId = (await this.#attempt(o, 'conversion'))?.id ?? null;
    if (result.kind === 'payout-review') {
      await this.#decide(o.tenantId, o.invoice.id, o.digest, { attemptId, rule: 'resume-after-interruption', decision: 'payout-permitted',
        reason: 'the finalized conversion was re-verified against the chain; only the recipient payout remains and a second conversion is refused',
        nextAction: 'prepare-payout', evidenceSource: 'independent-chain-reader', inputs: { operation: 'payout' } });
    } else {
      await this.#decide(o.tenantId, o.invoice.id, o.digest, { attemptId, rule: 'resume-after-interruption', decision: 'payout-blocked', reason: result.detail,
        nextAction: 'escalate', evidenceSource: 'journal-and-chain', inputs: { reason: result.reason } });
    }
    return result;
  }

  async #resume(tenantId: string, invoiceId: string, ports: Ports, policy: Policy): Promise<ResumeResult> {
    const state = await this.inspect(tenantId, invoiceId);
    if (state.state !== 'CONVERTED_UNPAID') return { kind: 'not-resumable', state: state.state, nextAction: state.nextAction };
    const o = await this.#obligation(tenantId, invoiceId);
    if (ports.clock() >= o.invoice.expires) {
      return { kind: 'blocked', reason: 'continuation-required', detail: 'the signed authorization has expired after conversion; a reviewed continuation is required and conversion cannot be reopened' };
    }
    let persisted: PersistedConversion;
    try { persisted = await this.#persistedConversion(o, (await this.#attempt(o, 'conversion'))!); }
    catch (error) { return { kind: 'blocked', reason: 'journal-inconsistent', detail: String((error as Error).message) }; }
    const proof = await verifyAuthorization(o.invoice, o.digest, o.audience, o.signatures, ports.clock());
    const conversion = await reverifyConversion(persisted, ports.reader as Pick<CeloReader, 'verifySettlement'>);
    if (!conversion) return { kind: 'blocked', reason: 'conversion-not-reverified', detail: 'the chain no longer confirms the recorded conversion; payout is not offered' };
    return { kind: 'payout-review', candidate: await reviewPayout(o.invoice, proof, conversion, ports, policy) };
  }
}
