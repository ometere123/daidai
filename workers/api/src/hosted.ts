/**
 * P14 runtime profile resolution. The Worker has exactly three runtime states and fails closed on any inconsistency:
 *   closed          every route returns 503 (the default, and the result of any invalid hosted configuration)
 *   isolated-local  P10-P13 local/Miniflare behaviour: product route only for http://127.0.0.1
 *   hosted          explicitly authorized staging or production pilot
 * Hosted mode never enables financial dispatch: there is no code path that signs, approves or broadcasts. The variable
 * DAIDAI_FINANCIAL_DISPATCH may only be absent or "disabled"; any other value closes the Worker.
 */
import { parseServiceKeys } from './handler.ts';

export type Profile = 'local' | 'staging' | 'production';
export type HostedEnv = Readonly<{
  DAIDAI_LAUNCH_MODE?: string; DAIDAI_ENV_PROFILE?: string; DAIDAI_ALLOWED_HOST?: string; DAIDAI_AUDIENCE?: string;
  DAIDAI_DISTRIBUTED_RATE?: string; DAIDAI_FINANCIAL_DISPATCH?: string; DAIDAI_SERVICE_KEYS?: string; DAIDAI_LOCAL_PRODUCT?: string;
}>;
export type Runtime =
  | Readonly<{ mode: 'closed' }>
  | Readonly<{ mode: 'isolated-local'; profile: 'local' }>
  | Readonly<{ mode: 'hosted'; profile: 'staging' | 'production'; host: string }>;

const closed: Runtime = Object.freeze({ mode: 'closed' });
const hostPattern = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function resolveRuntime(env: HostedEnv): Runtime {
  if (env.DAIDAI_FINANCIAL_DISPATCH !== undefined && env.DAIDAI_FINANCIAL_DISPATCH !== 'disabled') return closed;
  if (env.DAIDAI_LAUNCH_MODE === 'isolated-local') {
    if (env.DAIDAI_ENV_PROFILE !== undefined && env.DAIDAI_ENV_PROFILE !== 'local') return closed;
    return Object.freeze({ mode: 'isolated-local', profile: 'local' });
  }
  if (env.DAIDAI_LAUNCH_MODE !== 'hosted') return closed;
  const profile = env.DAIDAI_ENV_PROFILE;
  if (profile !== 'staging' && profile !== 'production') return closed;
  if (env.DAIDAI_LOCAL_PRODUCT !== undefined) return closed; // the local product switch must never coexist with hosted mode
  const host = env.DAIDAI_ALLOWED_HOST ?? '';
  if (!hostPattern.test(host) || host === 'localhost' || /^[0-9.]+$/.test(host)) return closed;
  let audience: URL;
  try { audience = new URL(env.DAIDAI_AUDIENCE ?? ''); } catch { return closed; }
  if (audience.protocol !== 'https:' || audience.origin !== env.DAIDAI_AUDIENCE || audience.hostname === host) return closed;
  if (env.DAIDAI_DISTRIBUTED_RATE !== '1') return closed; // hosted mode requires the shared D1 quota
  if (!parseServiceKeys(env.DAIDAI_SERVICE_KEYS)) return closed;
  return Object.freeze({ mode: 'hosted', profile, host });
}

/** True when the product route may be served for this request hostname under this runtime. */
export function productHostAllowed(runtime: Runtime, hostname: string): boolean {
  if (runtime.mode === 'isolated-local') return hostname === '127.0.0.1';
  if (runtime.mode === 'hosted') return hostname === runtime.host;
  return false;
}
