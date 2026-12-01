/**
 * POST /api/agreement: in-product agreement signing (H4), JSON.
 *   {step:'terms', id, as}                 -> the exact typed data this wallet must sign (role decided by the Worker)
 *   {step:'sign', id, as, signature}       -> stores the verified signature
 * `as` is 'merchant' (owner of the invoice) or 'payer' (reaches the invoice through the share link kept in the review cookie).
 * Origin-checked, session required, size-capped. The Worker verifies that the signer is the wallet named in the invoice.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { privateHeaders } from '../../../lib/app-gate';
import { productCall } from '../../../lib/daidai-api';
import { sameOrigin } from '../../../lib/origin';
import { productCookie } from '../../../lib/product';
import { readSessionToken } from '../../../lib/session';

export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: privateHeaders });

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new NextResponse('Forbidden', { status: 403, headers: privateHeaders });
  const token = await readSessionToken();
  if (!token) return json({ ok: false }, 401);
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return json({ ok: false }, 400);
  let body: Record<string, unknown> = {};
  try { const text = await request.text(); if (text.length > 2048) return json({ ok: false }, 400); body = JSON.parse(text); } catch { return json({ ok: false }, 400); }
  const id = typeof body.id === 'string' ? body.id : '';
  const code = body.as === 'payer' ? (await cookies()).get(productCookie)?.value : undefined;
  if (body.as === 'payer' && !code) return json({ ok: false }, 404);
  const common = { id, ...(code ? { code } : {}) };
  const reply = body.step === 'terms' ? await productCall({ kind: 'agreement-terms', ...common }, token)
    : body.step === 'sign' && typeof body.signature === 'string' ? await productCall({ kind: 'agree', ...common, signature: body.signature }, token) : null;
  if (!reply) return json({ ok: false }, 400);
  if (reply.kind === 'denied') return json({ ok: false }, 404);
  if (reply.kind !== 'agreement' && reply.kind !== 'agreed') return json({ ok: false, result: reply.kind }, reply.kind === 'conflict' ? 409 : 400);
  const a = reply.agreement;
  return json({ ok: true, role: a?.role, approval: a?.approval, consent: a?.consent, ...(reply.kind === 'agreement' ? { typedData: a?.typedData } : {}) });
}
