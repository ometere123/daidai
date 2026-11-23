import { appEnabled } from './app-gate.ts';

/**
 * True when the product (invoice creation, sharing, payer review) may be served by this server process.
 *   local : DAIDAI_LOCAL_PRODUCT=1, no VERCEL_ENV, API base http://127.0.0.1:<port> (P11-P13 behaviour, unchanged)
 *   hosted: P14. DAIDAI_HOSTED_PRODUCT=1 on a Vercel deployment, API base an https origin (the hosted Worker), and the
 *           private-route gate open (appEnabled). The public-release profile (DAIDAI_PUBLIC_RELEASE=1) always wins and closes it.
 * Either way the Worker still authenticates every call (service HMAC + viewer session) and keeps financial dispatch disabled.
 */
export function hostedProduct(env: NodeJS.ProcessEnv = process.env): boolean {
  const base = env.DAIDAI_API_BASE_URL;
  if (!appEnabled(env) || env.DAIDAI_HOSTED_PRODUCT !== '1' || !env.VERCEL_ENV || typeof base !== 'string') return false;
  if (env.DAIDAI_FINANCIAL_DISPATCH !== undefined && env.DAIDAI_FINANCIAL_DISPATCH !== 'disabled') return false;
  try { const u = new URL(base); return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash; } catch { return false; }
}

export function localProduct(env: NodeJS.ProcessEnv = process.env) {
  const base = env.DAIDAI_API_BASE_URL;
  if (hostedProduct(env)) return true;
  return appEnabled(env) && env.DAIDAI_LOCAL_PRODUCT === '1' && !env.VERCEL_ENV &&
    typeof base === 'string' && /^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(base);
}
export const productCookie = '__Host-daidai_review';
