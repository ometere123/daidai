-- Daidai core schema (generated; do not edit). Forward-only; applied once by `wrangler d1 migrations apply`.

CREATE TABLE IF NOT EXISTS invoices (
  tenant_id TEXT NOT NULL, invoice_id TEXT NOT NULL, body TEXT NOT NULL CHECK (json_valid(body)),
  digest TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision >= 0),
  PRIMARY KEY (tenant_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS tenant_directory (invoice_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS signatures (
  tenant_id TEXT NOT NULL, invoice_id TEXT NOT NULL, digest TEXT NOT NULL, approval TEXT NOT NULL, consent TEXT NOT NULL,
  PRIMARY KEY (tenant_id, invoice_id, digest)
);

CREATE TABLE IF NOT EXISTS viewer_sessions (
  token_sha256 TEXT PRIMARY KEY CHECK (length(token_sha256) = 64), viewer_id TEXT NOT NULL, tenant_id TEXT NOT NULL,
  authenticated_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invoice_permissions (
  tenant_id TEXT NOT NULL, viewer_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
  permission TEXT NOT NULL CHECK (permission = 'invoice:read'),
  PRIMARY KEY (tenant_id, viewer_id, invoice_id, permission)
);

CREATE TABLE IF NOT EXISTS attempts (
  attempt_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL, invoice_id TEXT NOT NULL, digest TEXT NOT NULL,
  recorded_revision INTEGER, lineage TEXT NOT NULL CHECK (lineage IN ('recorded', 'unresolved')),
  operation TEXT NOT NULL CHECK (operation IN ('conversion', 'payout')),
  created_at_ms INTEGER NOT NULL, authorization TEXT, envelope TEXT,
  hash TEXT, dispatch TEXT NOT NULL CHECK (dispatch IN ('claimed', 'hash-recorded', 'outcome-unknown')),
  closed TEXT CHECK (closed IS NULL OR closed IN ('verified-final', 'reconciled-not-landed')),
  CHECK ((lineage = 'recorded') = (recorded_revision IS NOT NULL AND authorization IS NOT NULL AND envelope IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_attempt ON attempts (tenant_id, invoice_id, digest, operation) WHERE closed IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS unique_hash ON attempts (hash) WHERE hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS attempt_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT NOT NULL REFERENCES attempts (attempt_id),
  kind TEXT NOT NULL CHECK (kind IN ('claimed', 'hash-recorded', 'outcome-unknown', 'verification', 'reconciliation', 'legacy-import', 'closed')),
  at_ms INTEGER NOT NULL, detail TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS attempt_no_replace BEFORE INSERT ON attempts
  WHEN EXISTS (SELECT 1 FROM attempts WHERE attempt_id = NEW.attempt_id)
  BEGIN SELECT RAISE(ABORT, 'attempt identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS events_no_replace BEFORE INSERT ON attempt_events
  WHEN NEW.seq IS NOT NULL AND EXISTS (SELECT 1 FROM attempt_events WHERE seq = NEW.seq)
  BEGIN SELECT RAISE(ABORT, 'attempt history is append-only'); END;

CREATE TRIGGER IF NOT EXISTS closed_attempt_frozen BEFORE UPDATE OF hash, dispatch ON attempts
  WHEN OLD.closed IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'closed attempts are frozen'); END;

CREATE TRIGGER IF NOT EXISTS operation_open_or_final BEFORE INSERT ON attempts
  WHEN EXISTS (SELECT 1 FROM attempts WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.invoice_id AND digest = NEW.digest
    AND operation = NEW.operation AND (closed IS NULL OR closed = 'verified-final'))
  BEGIN SELECT RAISE(ABORT, 'an attempt for this operation is open or finalized'); END;

CREATE TRIGGER IF NOT EXISTS invoice_operation_open_or_final BEFORE INSERT ON attempts
  WHEN EXISTS (SELECT 1 FROM attempts WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.invoice_id
    AND operation = NEW.operation AND (closed IS NULL OR closed = 'verified-final'))
  BEGIN SELECT RAISE(ABORT, 'an attempt for this invoice operation is open or finalized under some commitment'); END;

CREATE TRIGGER IF NOT EXISTS attempt_inserted_open BEFORE INSERT ON attempts WHEN NEW.closed IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'attempts are recorded open'); END;

CREATE TRIGGER IF NOT EXISTS hash_no_replace_insert BEFORE INSERT ON attempts
  WHEN NEW.hash IS NOT NULL AND EXISTS (SELECT 1 FROM attempts WHERE hash = NEW.hash)
  BEGIN SELECT RAISE(ABORT, 'transaction hash already belongs to another attempt'); END;

CREATE TRIGGER IF NOT EXISTS hash_no_replace_update BEFORE UPDATE OF hash ON attempts
  WHEN NEW.hash IS NOT NULL AND EXISTS (SELECT 1 FROM attempts WHERE hash = NEW.hash AND attempt_id <> OLD.attempt_id)
  BEGIN SELECT RAISE(ABORT, 'transaction hash already belongs to another attempt'); END;

CREATE TRIGGER IF NOT EXISTS reconciled_not_landed_disabled BEFORE UPDATE OF closed ON attempts
  WHEN NEW.closed = 'reconciled-not-landed'
  BEGIN SELECT RAISE(ABORT, 'reconciled-not-landed closure is disabled until authoritative reconciliation exists'); END;

CREATE TRIGGER IF NOT EXISTS verified_final_requires_hash BEFORE UPDATE OF closed ON attempts
  WHEN NEW.closed = 'verified-final' AND OLD.hash IS NULL
  BEGIN SELECT RAISE(ABORT, 'verified-final requires a recorded transaction hash'); END;

CREATE TRIGGER IF NOT EXISTS verified_final_requires_evidence BEFORE UPDATE OF closed ON attempts
  WHEN NEW.closed = 'verified-final' AND OLD.hash IS NOT NULL AND (
    (SELECT json_extract(detail, '$.result') FROM attempt_events WHERE attempt_id = OLD.attempt_id AND kind = 'verification' ORDER BY seq DESC LIMIT 1) IS NOT 'verified-final'
    OR (SELECT json_extract(detail, '$.hash') FROM attempt_events WHERE attempt_id = OLD.attempt_id AND kind = 'verification' ORDER BY seq DESC LIMIT 1) IS NOT OLD.hash
    OR (SELECT json_extract(detail, '$.verifier') FROM attempt_events WHERE attempt_id = OLD.attempt_id AND kind = 'verification' ORDER BY seq DESC LIMIT 1) IS NOT 'attested-evidence')
  BEGIN SELECT RAISE(ABORT, 'verified-final requires the latest independent verdict for the recorded hash'); END;

CREATE TRIGGER IF NOT EXISTS attempt_identity_immutable BEFORE UPDATE OF
  attempt_id, tenant_id, invoice_id, digest, recorded_revision, lineage, operation, created_at_ms, authorization, envelope ON attempts
  BEGIN SELECT RAISE(ABORT, 'attempt identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS attempt_hash_set_once BEFORE UPDATE OF hash ON attempts
  WHEN OLD.hash IS NOT NULL AND NEW.hash IS NOT OLD.hash
  BEGIN SELECT RAISE(ABORT, 'attempt hash is immutable'); END;

CREATE TRIGGER IF NOT EXISTS attempt_close_once BEFORE UPDATE OF closed ON attempts
  WHEN OLD.closed IS NOT NULL AND NEW.closed IS NOT OLD.closed
  BEGIN SELECT RAISE(ABORT, 'attempt closure is final'); END;

CREATE TRIGGER IF NOT EXISTS attempt_closed_terminal BEFORE UPDATE OF closed ON attempts
  WHEN OLD.closed IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'attempt closure is final'); END;

CREATE TRIGGER IF NOT EXISTS attempt_no_delete BEFORE DELETE ON attempts
  BEGIN SELECT RAISE(ABORT, 'attempts are retained'); END;

CREATE TRIGGER IF NOT EXISTS events_append_only_update BEFORE UPDATE ON attempt_events
  BEGIN SELECT RAISE(ABORT, 'attempt history is append-only'); END;

CREATE TRIGGER IF NOT EXISTS events_append_only_delete BEFORE DELETE ON attempt_events
  BEGIN SELECT RAISE(ABORT, 'attempt history is append-only'); END;

CREATE TABLE IF NOT EXISTS taker_nonces (
  chain_id INTEGER NOT NULL, sender TEXT NOT NULL, nonce INTEGER NOT NULL CHECK (nonce >= 0),
  attempt_id TEXT NOT NULL UNIQUE REFERENCES attempts (attempt_id), reserved_at_ms INTEGER NOT NULL,
  PRIMARY KEY (chain_id, sender, nonce)
);

CREATE TRIGGER IF NOT EXISTS taker_nonce_no_replace BEFORE INSERT ON taker_nonces
  WHEN EXISTS (SELECT 1 FROM taker_nonces WHERE (chain_id = NEW.chain_id AND sender = NEW.sender AND nonce = NEW.nonce) OR attempt_id = NEW.attempt_id)
  BEGIN SELECT RAISE(ABORT, 'taker nonce already reserved'); END;

CREATE TRIGGER IF NOT EXISTS taker_nonce_immutable BEFORE UPDATE ON taker_nonces
  BEGIN SELECT RAISE(ABORT, 'taker nonce reservations are immutable'); END;

CREATE TRIGGER IF NOT EXISTS taker_nonce_no_delete BEFORE DELETE ON taker_nonces
  BEGIN SELECT RAISE(ABORT, 'taker nonce reservations are immutable'); END;

ALTER TABLE viewer_sessions ADD COLUMN idle_expires_at_ms INTEGER;

ALTER TABLE viewer_sessions ADD COLUMN revoked_at_ms INTEGER;

ALTER TABLE viewer_sessions ADD COLUMN created_from TEXT;

ALTER TABLE viewer_sessions ADD COLUMN rotated_from TEXT;

CREATE TABLE IF NOT EXISTS viewer_invitations (
  code_sha256 TEXT PRIMARY KEY CHECK (length(code_sha256) = 64), tenant_id TEXT NOT NULL, viewer_id TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > created_at_ms),
  used_at_ms INTEGER, session_sha256 TEXT
);

CREATE TRIGGER IF NOT EXISTS viewer_invitations_single_use BEFORE UPDATE OF used_at_ms, session_sha256 ON viewer_invitations
WHEN OLD.used_at_ms IS NOT NULL OR OLD.session_sha256 IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'invitation already used'); END;

CREATE TRIGGER IF NOT EXISTS viewer_invitations_immutable BEFORE UPDATE OF code_sha256, tenant_id, viewer_id, created_at_ms, expires_at_ms
ON viewer_invitations BEGIN SELECT RAISE(ABORT, 'invitation identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS viewer_sessions_no_unrevoke BEFORE UPDATE OF revoked_at_ms ON viewer_sessions
WHEN OLD.revoked_at_ms IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'session revocation is final'); END;

CREATE TRIGGER IF NOT EXISTS viewer_sessions_immutable BEFORE UPDATE OF token_sha256, viewer_id, tenant_id, authenticated_at_ms,
expires_at_ms, created_from, rotated_from ON viewer_sessions BEGIN SELECT RAISE(ABORT, 'session identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS viewer_sessions_idle_bounded BEFORE UPDATE OF idle_expires_at_ms ON viewer_sessions
WHEN NEW.idle_expires_at_ms IS NULL OR NEW.idle_expires_at_ms > NEW.expires_at_ms
BEGIN SELECT RAISE(ABORT, 'idle expiry beyond absolute expiry'); END;

CREATE INDEX IF NOT EXISTS viewer_sessions_by_viewer ON viewer_sessions (tenant_id, viewer_id);

CREATE TABLE IF NOT EXISTS service_nonces (
  key_id TEXT NOT NULL, nonce TEXT NOT NULL, seen_at_ms INTEGER NOT NULL, PRIMARY KEY (key_id, nonce)
);

CREATE INDEX IF NOT EXISTS service_nonces_by_age ON service_nonces (seen_at_ms);

CREATE TABLE IF NOT EXISTS launch_rate (scope TEXT PRIMARY KEY, window INTEGER NOT NULL, uses INTEGER NOT NULL);
