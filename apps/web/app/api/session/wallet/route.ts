/**
 * POST /api/session/wallet: wallet sign-in (H1), two JSON steps.
 *   {step:'challenge', address}                  -> the Worker's server-composed EIP-712 challenge (no funds, no approval)
 *   {step:'verify', address, nonce, signature}   -> on success sets the session cookie; any failure is one uniform 403
 * Origin-checked, size-capped, never logs input. The service credential stays on the server.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { appEnabled, privateHeaders } from '../../../../lib/app-gate';
import { walletChallenge, walletSession } from '../../../../lib/daidai-api';
import { sameOrigin } from '../../../../lib/origin';
import { productCookie } from '../../../../lib/product';
import { cookieAttributes, SESSION_COOKIE, sessionMaxAge } from '../../../../lib/session';
import { WALLET_COOKIE } from '../../../../lib/wallet-cookie';

export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: privateHeaders });

export async function POST(request: NextRequest) {
  if (!appEnabled()) return new NextResponse('Not found', { status: 404, headers: privateHeaders });
  if (!sameOrigin(request)) return new NextResponse('Forbidden', { status: 403, headers: privateHeaders });
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return json({ ok: false }, 400);
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.length > 2048) return json({ ok: false }, 400);
    body = JSON.parse(text);
  } catch { return json({ ok: false }, 400); }
  const address = typeof body.address === 'string' ? body.address.toLowerCase() : '';
  if (!/^0x[a-f0-9]{40}$/.test(address)) return json({ ok: false }, 400);

  if (body.step === 'challenge') {
    const challenge = await walletChallenge(address);
    return challenge ? json({ ok: true, nonce: challenge.nonce, expiresAtMs: challenge.expiresAtMs, typedData: challenge.typedData }) : json({ ok: false }, 503);
  }
  if (body.step !== 'verify' || typeof body.nonce !== 'string' || typeof body.signature !== 'string') return json({ ok: false }, 400);
  const result = await walletSession(address, body.nonce, body.signature);
  const maxAge = result.kind === 'session' ? sessionMaxAge(result.expiresAtMs) : null;
  if (result.kind !== 'session' || maxAge === null) return json({ ok: false }, 403);
  const response = json({ ok: true });
  response.cookies.set(SESSION_COOKIE, result.token, { ...cookieAttributes, maxAge });
  response.cookies.set(WALLET_COOKIE, address, { ...cookieAttributes, maxAge });
  response.cookies.set(productCookie, '', { ...cookieAttributes, maxAge: 0 });
  return response;
}

export function GET() {
  return new NextResponse('Method not allowed', { status: 405, headers: { ...privateHeaders, allow: 'POST' } });
}
