import { createHash } from 'node:crypto';
import { cngn, chain, commit, usdt } from '../../../src/invoice-core.ts';
import { parseProduct, parseProductReply, parseRevision, type Revision } from '../../../src/product-contract.ts';
import type { AuthenticatedViewer } from '../../../src/viewer-access.ts';
import { sha256Hex } from '../../../src/service-auth.ts';
import { recoverTypedDataAddress, type Hex } from 'viem';
import { authorizationMessage, authorizationPacket } from '../../../src/authorization.ts';
import { verifyDecisionChain } from '../../../src/decision-chain.ts';
import { listDecisions } from './d1-decisions.ts';
import { D1ObligationReader } from './d1-journal-read.ts';
import type { D1Like } from './d1-schema.ts';

type Row = { body: string; revision: number; id: string; tenant: string };
const taker = '0xe4f6b961e91b1c5c17ff34a33cbb5a998589e49e';
const retention = 24 * 60 * 60 * 1000;

function invoiceOf(r: Revision, tenant: string) {
  const nonce = createHash('sha256').update(JSON.stringify(['daidai.p11.tenant-invoice', tenant, r.id])).digest('hex').slice(0, 32);
  return commit({ id: r.id, version: r.revision, source: 'Daidai P11', nonce, chain, sell: usdt, sellDecimals: 6,
    buy: cngn, buyDecimals: 6, buyAmount: r.target, maxSell: r.cap, recipient: r.recipient, approver: r.approver,
    taker: r.payer ?? taker, expires: r.expiry });
}
const digest = (r: Revision, tenant: string) => invoiceOf(r, tenant).digest;
function decode(row: Row): Revision {
  const r = parseRevision(JSON.parse(row.body));
  if (!r || r.revision !== row.revision || r.id !== row.id || r.state === 'committed' && r.digest !== digest(r, row.tenant)) throw Error('revision invalid');
  return r;
}

/**
 * hosted: the real-user profile. Every revision names its payer; the recipient is the authenticated merchant wallet (so
 * ownership of the receiving wallet is proven by the sign-in); the approver is the payer, who signs the invoice approval.
 * Outside hosted mode the constant qualification taker still applies to revisions without a payer.
 */
export async function product(db: D1Like, viewer: AuthenticatedViewer, raw: string, now: number, opts: Readonly<{ hosted?: boolean; audience?: string }> = {}) {
  const { tenantId: tenant, viewerId: owner } = viewer;
  let request;
  try { request = parseProduct(JSON.parse(raw)); } catch { /* invalid wire */ }
  const reply = (kind: string, revisions: Revision[] = [], merchant = false, agreement?: Record<string, unknown>, obligation?: Record<string, unknown>) => {
    const wire = { version: 'p11.v1', kind, merchant, revisions, ...(agreement ? { agreement } : {}), ...(obligation ? { obligation } : {}) };
    if (!parseProductReply(wire)) throw Error('invalid product response');
    return wire;
  };
  if (!request) return reply('invalid');
  if (request.kind === 'redeem') {
    const row = await db.prepare(`SELECT r.body,r.id,r.revision,r.tenant FROM product_shares s
      JOIN product_revisions r ON r.tenant=s.tenant AND r.id=s.id AND r.revision=s.revision
      WHERE capability_hash=? AND revoked_at IS NULL AND expires_at>? AND NOT EXISTS (
        SELECT 1 FROM product_revisions n WHERE n.tenant=r.tenant AND n.id=r.id AND n.revision>r.revision)`)
      .bind(await sha256Hex(request.code), now).first<Row>();
    const r = row && decode(row);
    // A payer-bound invoice is visible only to that payer's wallet session, even with the capability code.
    if (r?.payer && r.payer !== owner) return reply('denied');
    return r?.state === 'committed' && r.expiry > now ? reply('revision', [r]) : reply('denied');
  }
  if (request.kind === 'agreement-terms' || request.kind === 'agree' || request.kind === 'obligation' || request.kind === 'obligation-import') {
    // H4. Hosted only. The merchant reaches the revision by owning it; the payer reaches it only through a live share code,
    // and in both cases only the wallet named in the committed invoice can obtain terms or add its signature.
    if (!opts.hosted || !opts.audience) return reply('invalid');
    const found = request.code
      ? await db.prepare(`SELECT r.body,r.id,r.revision,r.tenant FROM product_shares s
          JOIN product_revisions r ON r.tenant=s.tenant AND r.id=s.id AND r.revision=s.revision
          WHERE capability_hash=? AND revoked_at IS NULL AND expires_at>? AND NOT EXISTS (
            SELECT 1 FROM product_revisions n WHERE n.tenant=r.tenant AND n.id=r.id AND n.revision>r.revision)`)
          .bind(await sha256Hex(request.code), now).first<Row>()
      : await db.prepare('SELECT body,id,revision,tenant FROM product_revisions WHERE tenant=? AND owner=? AND id=? ORDER BY revision DESC LIMIT 1')
          .bind(tenant, owner, request.id).first<Row>();
    const rev = found && decode(found);
    if (!found || !rev || rev.id !== request.id) return reply('denied');
    if (rev.state !== 'committed' || rev.expiry <= now) return reply('conflict');
    const role = owner === rev.recipient ? 'recipient consent' : owner === rev.approver ? 'invoice approval' : null;
    if (!role) return reply('denied');
    const { invoice, digest: committed } = invoiceOf(rev, found.tenant);
    const message = authorizationMessage(invoice, committed, role, opts.audience);
    const signed = async () => {
      const rows = await db.prepare('SELECT role FROM agreements WHERE tenant=? AND id=? AND revision=?').bind(found.tenant, rev.id, rev.revision).all<{ role: string }>();
      return { approval: rows.results.some(x => x.role === 'invoice approval'), consent: rows.results.some(x => x.role === 'recipient consent') };
    };
    const asMerchant = role === 'recipient consent';
    if (request.kind === 'obligation' || request.kind === 'obligation-import') {
      // Read the obligation as the journal derives it (and, explicitly, import the finished agreement into the journal).
      // Both named participants may read; nothing here can claim, sign, send or dispatch.
      const journal = new D1ObligationReader(db, { clock: () => now });
      if (request.kind === 'obligation-import') {
        const rows = await db.prepare('SELECT role, signature FROM agreements WHERE tenant=? AND id=? AND revision=?').bind(found.tenant, rev.id, rev.revision).all<{ role: string; signature: string }>();
        const approval = rows.results.find(x => x.role === 'invoice approval')?.signature, consent = rows.results.find(x => x.role === 'recipient consent')?.signature;
        if (!approval || !consent) return reply('conflict');
        try { await journal.importAgreement({ tenantId: found.tenant, invoice, origin: opts.audience, signatures: { approval: approval as Hex, consent: consent as Hex } }); }
        catch { return reply('conflict'); }
      }
      let state;
      try { state = await journal.inspect(found.tenant, rev.id); } catch { return reply('conflict'); }
      const decisions = await listDecisions(db, found.tenant, rev.id);
      return reply('obligation', [rev], asMerchant, undefined, {
        state: state.state, nextAction: state.nextAction, reason: state.reason, conversionHash: state.conversion?.hash ?? null, payoutHash: state.payout?.hash ?? null,
        chainOk: verifyDecisionChain(decisions).ok,
        decisions: decisions.map(d => ({ seq: d.seq, rule: d.rule, decision: d.decision, reason: d.reason, nextAction: d.nextAction, evidenceSource: d.evidenceSource,
          observedAtMs: d.observedAtMs, hash: d.hash, prevHash: d.prevHash, attemptId: d.attemptId })),
      });
    }
    if (request.kind === 'agreement-terms') {
      const typedData = JSON.parse(authorizationPacket(invoice, committed, role, opts.audience).typedData);
      return reply('agreement', [rev], asMerchant, { role, typedData, ...await signed() });
    }
    let signer: string;
    try { signer = (await recoverTypedDataAddress({ ...message, signature: request.signature as Hex })).toLowerCase(); } catch { return reply('invalid'); }
    if (signer !== owner) return reply('invalid');
    const written = await db.prepare(`INSERT OR IGNORE INTO agreements (tenant, id, revision, digest, role, signer, signature, audience, signed_at_ms)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM product_revisions WHERE tenant=? AND id=? AND revision=? AND NOT EXISTS (
        SELECT 1 FROM product_revisions n WHERE n.tenant=? AND n.id=? AND n.revision>?))`)
      .bind(found.tenant, rev.id, rev.revision, committed, role, signer, request.signature, opts.audience, now, found.tenant, rev.id, rev.revision, found.tenant, rev.id, rev.revision).run();
    if (!written.success) throw Error('agreement unavailable');
    return reply('agreed', [rev], asMerchant, { role, typedData: null, ...await signed() });
  }
  const merchant = !!await db.prepare('SELECT 1 FROM product_merchants WHERE tenant=? AND viewer=?').bind(tenant, owner).first();
  if (!merchant) return request.kind === 'list' ? reply('list') : reply('denied');
  if (request.kind === 'list') {
    const result = await db.prepare(`SELECT r.body,r.id,r.revision,r.tenant FROM product_revisions r
      WHERE r.tenant=? AND r.owner=? AND NOT EXISTS (SELECT 1 FROM product_revisions n
        WHERE n.tenant=r.tenant AND n.id=r.id AND n.revision>r.revision) ORDER BY r.rowid DESC LIMIT 100`)
      .bind(tenant, owner).all<Row>();
    if (!result.success) throw Error('list unavailable');
    return reply('list', result.results.map(decode), true);
  }
  const { id } = request;
  const latest = async () => {
    const row = await db.prepare('SELECT body,id,revision,tenant FROM product_revisions WHERE tenant=? AND owner=? AND id=? ORDER BY revision DESC LIMIT 1')
      .bind(tenant, owner, id).first<Row>();
    return row ? decode(row) : null;
  };
  if (request.kind === 'detail') {
    const result = await db.prepare('SELECT body,id,revision,tenant FROM product_revisions WHERE tenant=? AND owner=? AND id=? ORDER BY revision DESC LIMIT 100')
      .bind(tenant, owner, id).all<Row>();
    if (!result.success) throw Error('history unavailable');
    return result.results.length ? reply('history', result.results.map(decode), true) : reply('denied');
  }
  const current = await latest();
  if (request.kind === 'share' || request.kind === 'revoke') {
    if (!current) return reply('denied');
    if (request.kind === 'revoke') {
      const result = await db.prepare('UPDATE product_shares SET revoked_at=? WHERE tenant=? AND id=? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM product_merchants WHERE tenant=? AND viewer=?)')
        .bind(now, tenant, id, tenant, owner).run();
      if (!result.success) throw Error('revocation unavailable');
      return reply('revoked', [], true);
    }
    if (current.state !== 'committed' || current.expiry <= now) return reply('conflict');
    const hash = await sha256Hex(request.code);
    const result = await db.prepare(`INSERT INTO product_shares
      SELECT ?,?,?,?, ?,NULL WHERE ?=(SELECT MAX(revision) FROM product_revisions WHERE tenant=? AND id=?)
      AND EXISTS (SELECT 1 FROM product_merchants WHERE tenant=? AND viewer=?)
      ON CONFLICT DO NOTHING`).bind(hash, tenant, id, current.revision, Math.min(now + retention, current.expiry), current.revision, tenant, id, tenant, owner).run();
    if (!result.success) throw Error('sharing unavailable');
    const share = await db.prepare('SELECT 1 FROM product_shares WHERE capability_hash=? AND tenant=? AND id=? AND revision=? AND revoked_at IS NULL AND expires_at>?')
      .bind(hash, tenant, id, current.revision, now).first();
    return share ? reply('shared', [], true) : reply('conflict');
  }
  if (!('expected' in request)) return reply('invalid');
  const { expected, key } = request;
  const hash = await sha256Hex(JSON.stringify(request));
  const replay = async () => {
    const row = await db.prepare('SELECT body,id,revision,tenant,request_hash FROM product_revisions WHERE tenant=? AND owner=? AND operation_key=?')
      .bind(tenant, owner, key).first<Row & { request_hash: string }>();
    return row ? row.request_hash === hash ? reply('revision', [decode(row)], true) : reply('conflict') : null;
  };
  const existing = await replay();
  if (existing) return existing;
  if (expected > 0 && !current) return reply('denied');
  if ((current?.revision ?? 0) !== expected || current?.state === 'cancelled' || current?.state === 'committed' && request.kind !== 'cancel') return reply('conflict');
  const terms = request.kind === 'save' ? request.draft : current;
  if (opts.hosted && terms && (!terms.payer || terms.recipient !== owner || terms.approver !== terms.payer)) return reply('invalid');
  if (!terms || request.kind !== 'cancel' && (terms.expiry <= now || terms.expiry > now + 90 * retention)) return reply('invalid');
  const revision: Revision = { id, target: terms.target, cap: terms.cap, recipient: terms.recipient, approver: terms.approver,
    ...(terms.payer ? { payer: terms.payer } : {}), expiry: terms.expiry, at: now, revision: expected + 1,
    state: request.kind === 'save' ? 'draft' : request.kind === 'commit' ? 'committed' : 'cancelled', digest: current?.digest ?? null };
  if (revision.state === 'committed') revision.digest = digest(revision, tenant);
  const result = await db.prepare(`INSERT INTO product_revisions
    SELECT ?,?,?,?,?,?,? WHERE ?=COALESCE((SELECT MAX(revision) FROM product_revisions WHERE tenant=? AND id=?),0)
    AND EXISTS (SELECT 1 FROM product_merchants WHERE tenant=? AND viewer=?) ON CONFLICT DO NOTHING`)
    .bind(tenant, owner, id, revision.revision, key, hash, JSON.stringify(revision), expected, tenant, id, tenant, owner).run();
  if (!result.success) throw Error('revision unavailable');
  return await replay() ?? reply('conflict');
}
