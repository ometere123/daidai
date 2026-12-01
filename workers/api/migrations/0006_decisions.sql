-- Daidai agent decision records (generated; do not edit).

CREATE TABLE IF NOT EXISTS agent_decisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, invoice_id TEXT NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  attempt_id TEXT, rule TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL, next_action TEXT NOT NULL,
  evidence_source TEXT NOT NULL, inputs TEXT NOT NULL CHECK (json_valid(inputs)), observed_at_ms INTEGER NOT NULL,
  prev_hash TEXT NOT NULL CHECK (length(prev_hash) = 64), hash TEXT NOT NULL UNIQUE CHECK (length(hash) = 64)
);

CREATE UNIQUE INDEX IF NOT EXISTS agent_decisions_one_successor ON agent_decisions (tenant_id, invoice_id, prev_hash);

CREATE INDEX IF NOT EXISTS agent_decisions_by_obligation ON agent_decisions (tenant_id, invoice_id, seq);

CREATE TRIGGER IF NOT EXISTS agent_decisions_no_update BEFORE UPDATE ON agent_decisions BEGIN SELECT RAISE(ABORT, 'decisions are immutable'); END;

CREATE TRIGGER IF NOT EXISTS agent_decisions_no_delete BEFORE DELETE ON agent_decisions BEGIN SELECT RAISE(ABORT, 'decisions are retained'); END;
