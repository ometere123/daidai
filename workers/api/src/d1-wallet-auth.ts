/**
 * Wallet sign-in on D1 (H1). Challenge issuance and a single-use, signature-verified exchange for a session.
 *
 * Properties: the Worker composes and stores the challenge (audience from deployment config, never from the request); a
 * wallet outside the pilot allowlist receives a well-formed but unstored challenge, so issuance leaks no membership and the
 * exchange fails uniformly; the signature is verified before anything is consumed; consumption, session creation and the
 * merchant role grant are one atomic batch conditional on the challenge still being unused, so one proof yields at most one
 * session even under concurrency. Raw nonces and session tokens are never stored, only SHA-256.
 */
import { sha256Hex } from '../../../src/service-auth.ts';
import { WALLET_CHALLENGE_TTL_MS, verifyWalletSignIn, walletSignInPayload, type WalletChallenge } from '../../../src/wallet-auth.ts';
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, randomSecret, type IssuedSession } from './d1-auth.ts';
import type { D1Like, D1Result } from './d1-schema.ts';

const changes = (r: D1Result | undefined) => Number((r?.meta as { changes?: unknown } | undefined)?.changes ?? 0);

export type IssuedChallenge = Readonly<{ nonce: string; expiresAtMs: number; typedData: ReturnType<typeof walletSignInPayload> }>;

export async function issueWalletChallenge(db: D1Like, address: string, audience: string, nowMs: number): Promise<IssuedChallenge> {
  const challenge: WalletChallenge = { address, audience, nonce: randomSecret(), issuedAtMs: nowMs, expiresAtMs: nowMs + WALLET_CHALLENGE_TTL_MS };
  const allowed = await db.prepare('SELECT 1 FROM pilot_wallets WHERE address = ? AND revoked_at_ms IS NULL').bind(address).first();
  if (allowed) {
    // Keep at most a handful of live challenges per wallet so the table cannot be filled from one address.
    await db.batch([
      db.prepare('DELETE FROM wallet_challenges WHERE address = ? AND used_at_ms IS NULL AND expires_at_ms <= ?').bind(address, nowMs),
      db.prepare(`INSERT INTO wallet_challenges (nonce_sha256, address, audience, issued_at_ms, expires_at_ms)
        SELECT ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM wallet_challenges WHERE address = ? AND used_at_ms IS NULL AND expires_at_ms > ?) < 5`)
        .bind(await sha256Hex(challenge.nonce), address, audience, nowMs, challenge.expiresAtMs, address, nowMs),
    ]);
  }
  return Object.freeze({ nonce: challenge.nonce, expiresAtMs: challenge.expiresAtMs, typedData: walletSignInPayload(challenge) });
}

/** Returns a session, or null for every failure (unknown, expired, used, wrong signer, not allowlisted, revoked). */
export async function exchangeWalletProof(db: D1Like, input: { address: string; nonce: string; signature: string }, nowMs: number): Promise<IssuedSession | null> {
  const nonceHash = await sha256Hex(input.nonce);
  const row = await db.prepare(`SELECT address, audience, issued_at_ms, expires_at_ms FROM wallet_challenges
    WHERE nonce_sha256 = ? AND address = ? AND used_at_ms IS NULL AND expires_at_ms > ?`).bind(nonceHash, input.address, nowMs).first<Record<string, unknown>>();
  if (!row || typeof row.audience !== 'string' || typeof row.issued_at_ms !== 'number' || typeof row.expires_at_ms !== 'number') return null;
  const challenge: WalletChallenge = { address: input.address, audience: row.audience, nonce: input.nonce, issuedAtMs: row.issued_at_ms, expiresAtMs: row.expires_at_ms };
  if (!await verifyWalletSignIn(challenge, input.signature)) return null;

  const token = randomSecret();
  const tokenHash = await sha256Hex(token);
  const expiresAtMs = nowMs + SESSION_ABSOLUTE_MS;
  const idle = Math.min(nowMs + SESSION_IDLE_MS, expiresAtMs);
  let results: D1Result[];
  try {
    results = await db.batch([
      // Only the request that wins this conditional update binds its own token hash; only it can then insert a session.
      db.prepare(`UPDATE wallet_challenges SET used_at_ms = ?, session_sha256 = ?
        WHERE nonce_sha256 = ? AND used_at_ms IS NULL AND session_sha256 IS NULL AND expires_at_ms > ?
          AND EXISTS (SELECT 1 FROM pilot_wallets WHERE address = ? AND revoked_at_ms IS NULL)`).bind(nowMs, tokenHash, nonceHash, nowMs, input.address),
      db.prepare(`INSERT INTO viewer_sessions (token_sha256, viewer_id, tenant_id, authenticated_at_ms, expires_at_ms, idle_expires_at_ms, revoked_at_ms, created_from, rotated_from)
        SELECT ?, w.address, w.tenant_id, ?, ?, ?, NULL, c.nonce_sha256, NULL FROM wallet_challenges c
        JOIN pilot_wallets w ON w.address = c.address AND w.revoked_at_ms IS NULL
        WHERE c.nonce_sha256 = ? AND c.session_sha256 = ?`).bind(tokenHash, nowMs, expiresAtMs, idle, nonceHash, tokenHash),
      db.prepare(`INSERT OR IGNORE INTO product_merchants (tenant, viewer)
        SELECT w.tenant_id, w.address FROM wallet_challenges c JOIN pilot_wallets w ON w.address = c.address AND w.role = 'merchant' AND w.revoked_at_ms IS NULL
        WHERE c.nonce_sha256 = ? AND c.session_sha256 = ?`).bind(nonceHash, tokenHash),
    ]);
  } catch (e) {
    if (/challenge already used/.test(String((e as Error)?.message ?? e))) return null;
    throw e;
  }
  if (results.length !== 3 || results.some(r => !r.success)) throw Error('wallet session exchange unavailable');
  if (changes(results[0]) !== 1 || changes(results[1]) !== 1) return null;
  return Object.freeze({ token, expiresAtMs, idleTimeoutMs: SESSION_IDLE_MS });
}

/** Operator-only (CLI): bind a wallet to a tenant and role. Idempotent for the identical binding. */
export async function addPilotWallet(db: D1Like, o: { address: string; role: 'merchant' | 'payer'; tenantId?: string; nowMs: number }): Promise<string> {
  if (!/^0x[0-9a-f]{40}$/.test(o.address)) throw Error('wallet address must be lowercase hex');
  const tenant = o.tenantId ?? 't-' + o.address.slice(2);
  await db.prepare('INSERT OR IGNORE INTO pilot_wallets (address, tenant_id, role, added_at_ms, revoked_at_ms) VALUES (?, ?, ?, ?, NULL)').bind(o.address, tenant, o.role, o.nowMs).run();
  const stored = await db.prepare('SELECT tenant_id, role, revoked_at_ms FROM pilot_wallets WHERE address = ?').bind(o.address).first<Record<string, unknown>>();
  if (!stored || stored.tenant_id !== tenant || stored.role !== o.role || stored.revoked_at_ms !== null) throw Error('wallet already bound differently or revoked');
  return tenant;
}
