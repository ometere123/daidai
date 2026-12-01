-- Daidai hosted obligation journal schema (generated; do not edit).

CREATE TABLE IF NOT EXISTS obligations (
  invoice_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  invoice TEXT NOT NULL, audience TEXT NOT NULL, approval_sig TEXT NOT NULL, consent_sig TEXT NOT NULL,
  imported_at_ms INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS obligations_immutable BEFORE UPDATE ON obligations
  BEGIN SELECT RAISE(ABORT, 'obligations are immutable'); END;

CREATE TRIGGER IF NOT EXISTS obligations_no_delete BEFORE DELETE ON obligations
  BEGIN SELECT RAISE(ABORT, 'obligations are retained'); END;

CREATE TABLE IF NOT EXISTS reviewed_envelopes (
  attempt_id TEXT PRIMARY KEY REFERENCES attempts (attempt_id),
  action TEXT NOT NULL CHECK (action IN ('swap', 'payout')),
  sender TEXT NOT NULL, recipient TEXT NOT NULL, buy_token TEXT NOT NULL, sell_token TEXT NOT NULL,
  amount TEXT NOT NULL, debit TEXT NOT NULL,
  tx_to TEXT NOT NULL, tx_data TEXT NOT NULL, tx_value TEXT NOT NULL, chain_id INTEGER NOT NULL,
  bounds TEXT NOT NULL, reviewed_at_ms INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS reviewed_envelopes_immutable BEFORE UPDATE ON reviewed_envelopes
  BEGIN SELECT RAISE(ABORT, 'reviewed envelopes are immutable'); END;

CREATE TRIGGER IF NOT EXISTS reviewed_envelopes_no_delete BEFORE DELETE ON reviewed_envelopes
  BEGIN SELECT RAISE(ABORT, 'reviewed envelopes are retained'); END;
