import { address, atomic } from './invoice-core.ts';

export const productPath = '/v1/product';
export const productId = /^[0-9a-f]{32}$/;
export const shareCode = /^[A-Za-z0-9_-]{43}$/;
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const matches = (v: unknown, re: RegExp): v is string => typeof v === 'string' && re.test(v);

/** `payer` is the wallet that will fund the invoice (the Textile taker). Absent only on qualification-mode and legacy revisions. */
export type Draft = { recipient: string; approver: string; target: string; cap: string; expiry: number; payer?: string };
export type Revision = Draft & { id: string; revision: number; state: 'draft' | 'committed' | 'cancelled'; digest: string | null; at: number };

export function parseDraft(value: unknown): Draft | null {
  const v = obj(value);
  if (!integer(v.expiry) || !matches(v.target, /^[0-9]{1,78}$/) || !matches(v.cap, /^[0-9]{1,78}$/) ||
      typeof v.recipient !== 'string' || typeof v.approver !== 'string') return null;
  try {
    if (atomic(v.target) === 0n || atomic(v.cap) === 0n) return null;
    const base = { target: v.target, cap: v.cap, expiry: v.expiry, recipient: address(v.recipient), approver: address(v.approver) };
    if (v.payer === undefined) return base;
    if (typeof v.payer !== 'string') return null;
    const payer = address(v.payer);
    return payer === base.recipient ? null : { ...base, payer };
  } catch { return null; }
}
export function parseRevision(value: unknown): Revision | null {
  const v = obj(value), draft = parseDraft(v);
  if (!draft || !matches(v.id, productId) || !integer(v.revision) || !integer(v.at) || v.revision < 1) return null;
  if (v.state !== 'draft' && v.state !== 'committed' && v.state !== 'cancelled') return null;
  if (v.digest !== null && !matches(v.digest, /^[0-9a-f]{64}$/)) return null;
  if (v.state === 'draft' && v.digest !== null || v.state === 'committed' && v.digest === null) return null;
  return { ...draft, id: v.id, revision: v.revision, state: v.state, digest: v.digest, at: v.at };
}
export type ProductRequest =
  | { kind: 'list' }
  | { kind: 'redeem'; code: string }
  | { kind: 'detail'; id: string }
  | { kind: 'revoke'; id: string }
  | { kind: 'share'; id: string; code: string }
  | { kind: 'agreement-terms'; id: string; code?: string }
  | { kind: 'agree'; id: string; signature: string; code?: string }
  | { kind: 'obligation'; id: string; code?: string }
  | { kind: 'obligation-import'; id: string; code?: string }
  | { kind: 'save'; id: string; key: string; expected: number; draft: Draft }
  | { kind: 'commit' | 'cancel'; id: string; key: string; expected: number };

export function parseProduct(value: unknown): ProductRequest | null {
  const v = obj(value);
  if (v.version !== 'p11.v1') return null;
  if (v.kind === 'list') return { kind: 'list' } as const;
  if (v.kind === 'redeem') return matches(v.code, shareCode) ? { kind: v.kind, code: v.code } as const : null;
  if (!matches(v.id, productId)) return null;
  const id = v.id;
  if (v.kind === 'detail' || v.kind === 'revoke') return { kind: v.kind, id } as const;
  if (v.kind === 'agreement-terms' || v.kind === 'agree' || v.kind === 'obligation' || v.kind === 'obligation-import') {
    if (v.code !== undefined && !matches(v.code, shareCode)) return null;
    const code = v.code === undefined ? {} : { code: v.code as string };
    if (v.kind === 'agreement-terms' || v.kind === 'obligation' || v.kind === 'obligation-import') return { kind: v.kind, id, ...code } as const;
    return matches(v.signature, /^0x[0-9a-fA-F]{130}$/) ? { kind: v.kind, id, signature: v.signature, ...code } as const : null;
  }
  if (v.kind === 'share') return matches(v.code, shareCode) ? { kind: v.kind, id, code: v.code } as const : null;
  if ((v.kind !== 'save' && v.kind !== 'commit' && v.kind !== 'cancel') || !matches(v.key, productId) || !integer(v.expected) || v.expected >= 99) return null;
  if (v.kind !== 'save') return v.expected > 0 ? { kind: v.kind, id, key: v.key, expected: v.expected } as const : null;
  const draft = parseDraft(v.draft);
  return draft ? { kind: v.kind, id, key: v.key, expected: v.expected, draft } as const : null;
}
export type DecisionView = Readonly<{ seq: number; rule: string; decision: string; reason: string; nextAction: string; evidenceSource: string; observedAtMs: number; hash: string; prevHash: string; attemptId: string | null }>;
export type ObligationView = Readonly<{ state: string; nextAction: string; reason: string; conversionHash: string | null; payoutHash: string | null; chainOk: boolean; decisions: readonly DecisionView[] }>;
export function parseProductReply(value: unknown) {
  const v = obj(value);
  if (v.version !== 'p11.v1' || !['list','history','revision','shared','revoked','denied','invalid','conflict','unavailable','agreement','agreed','obligation'].includes(String(v.kind))) return null;
  const kind = v.kind as 'list'|'history'|'revision'|'shared'|'revoked'|'denied'|'invalid'|'conflict'|'unavailable'|'agreement'|'agreed'|'obligation';
  if (!Array.isArray(v.revisions) || v.revisions.length > 100 || typeof v.merchant !== 'boolean') return null;
  const revisions = v.revisions.map(parseRevision);
  if (!revisions.every((r): r is Revision => r !== null)) return null;
  const single = kind === 'revision' || kind === 'agreement' || kind === 'agreed' || kind === 'obligation';
  if (['list','history','revision','agreement','agreed','obligation'].includes(kind) ? single && revisions.length !== 1 : revisions.length !== 0) return null;
  const a = v.agreement === undefined ? undefined : obj(v.agreement);
  if (a && ((a.role !== 'invoice approval' && a.role !== 'recipient consent') || typeof a.approval !== 'boolean' || typeof a.consent !== 'boolean' ||
      (a.typedData !== null && typeof a.typedData !== 'object'))) return null;
  const ob = v.obligation === undefined ? undefined : obj(v.obligation);
  if (ob) {
    const ds = ob.decisions;
    if (typeof ob.state !== 'string' || typeof ob.nextAction !== 'string' || typeof ob.reason !== 'string' || typeof ob.chainOk !== 'boolean' ||
        !Array.isArray(ds) || ds.length > 200 || !ds.every(d => { const x = obj(d); return integer(x.seq) && ['rule', 'decision', 'reason', 'nextAction', 'evidenceSource', 'hash', 'prevHash'].every(k => typeof x[k] === 'string') && integer(x.observedAtMs); })) return null;
  }
  return { kind, revisions, merchant: v.merchant, ...(ob ? { obligation: ob as unknown as ObligationView } : {}), ...(a ? { agreement: a as { role: 'invoice approval' | 'recipient consent'; approval: boolean; consent: boolean; typedData: Record<string, unknown> | null } } : {}) };
}
