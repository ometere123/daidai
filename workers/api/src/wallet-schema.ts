/**
 * Wallet sign-in tables (H1). Forward-only; shipped as migration 0003 and applied by applySchema for tests.
 * pilot_wallets is the controlled-pilot allowlist and the explicit role and tenant binding of a wallet. It is written only by
 * the operator CLI (Cloudflare credentials), never by an HTTP route.
 */
export const WALLET_SCHEMA_STATEMENTS: readonly string[] = Object.freeze([
  `CREATE TABLE IF NOT EXISTS pilot_wallets (
  address TEXT PRIMARY KEY CHECK (length(address) = 42 AND substr(address, 1, 2) = '0x' AND lower(address) = address),
  tenant_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('merchant', 'payer')),
  added_at_ms INTEGER NOT NULL, revoked_at_ms INTEGER
)`,
  `CREATE TRIGGER IF NOT EXISTS pilot_wallets_identity_immutable BEFORE UPDATE OF address, tenant_id, role, added_at_ms ON pilot_wallets
  BEGIN SELECT RAISE(ABORT, 'wallet binding is immutable; revoke and add a new binding'); END`,
  `CREATE TRIGGER IF NOT EXISTS pilot_wallets_no_unrevoke BEFORE UPDATE OF revoked_at_ms ON pilot_wallets
  WHEN OLD.revoked_at_ms IS NOT NULL BEGIN SELECT RAISE(ABORT, 'wallet revocation is final'); END`,
  `CREATE TABLE IF NOT EXISTS wallet_challenges (
  nonce_sha256 TEXT PRIMARY KEY CHECK (length(nonce_sha256) = 64), address TEXT NOT NULL, audience TEXT NOT NULL,
  issued_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > issued_at_ms),
  used_at_ms INTEGER, session_sha256 TEXT
)`,
  `CREATE TRIGGER IF NOT EXISTS wallet_challenges_single_use BEFORE UPDATE OF used_at_ms, session_sha256 ON wallet_challenges
  WHEN OLD.used_at_ms IS NOT NULL OR OLD.session_sha256 IS NOT NULL BEGIN SELECT RAISE(ABORT, 'challenge already used'); END`,
  `CREATE TRIGGER IF NOT EXISTS wallet_challenges_immutable BEFORE UPDATE OF nonce_sha256, address, audience, issued_at_ms, expires_at_ms ON wallet_challenges
  BEGIN SELECT RAISE(ABORT, 'challenge identity is immutable'); END`,
  `CREATE INDEX IF NOT EXISTS wallet_challenges_by_address ON wallet_challenges (address, issued_at_ms)`,
]);
