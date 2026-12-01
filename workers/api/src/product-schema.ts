import type { D1Like } from './d1-schema.ts';
import { AGREEMENT_SCHEMA_STATEMENTS } from './agreement-schema.ts';
import { JOURNAL_SCHEMA_STATEMENTS } from '../../../src/journal-core.ts';
import { DECISION_SCHEMA_STATEMENTS } from './d1-decisions.ts';

export const PRODUCT_SCHEMA_STATEMENTS: readonly string[] = [
  'CREATE TABLE IF NOT EXISTS product_schema (version INTEGER PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS product_merchants (tenant TEXT NOT NULL, viewer TEXT NOT NULL, PRIMARY KEY (tenant, viewer))',
  `CREATE TABLE IF NOT EXISTS product_revisions (
    tenant TEXT NOT NULL, owner TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
    operation_key TEXT NOT NULL, request_hash TEXT NOT NULL, body TEXT NOT NULL,
    PRIMARY KEY (tenant, id, revision), UNIQUE (tenant, owner, operation_key)
  )`,
  `CREATE TRIGGER IF NOT EXISTS product_revisions_no_update BEFORE UPDATE ON product_revisions
    BEGIN SELECT RAISE(ABORT, 'immutable revision'); END`,
  `CREATE TRIGGER IF NOT EXISTS product_revisions_no_delete BEFORE DELETE ON product_revisions
    BEGIN SELECT RAISE(ABORT, 'immutable revision'); END`,
  `CREATE TABLE IF NOT EXISTS product_shares (
    capability_hash TEXT PRIMARY KEY, tenant TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
    expires_at INTEGER NOT NULL, revoked_at INTEGER,
    FOREIGN KEY (tenant, id, revision) REFERENCES product_revisions(tenant, id, revision)
  )`,
  'CREATE INDEX IF NOT EXISTS product_shares_invoice ON product_shares(tenant, id)',
  'INSERT OR IGNORE INTO product_schema VALUES (1)',
];

export async function applyProductSchema(db: D1Like) {
  const all = [...PRODUCT_SCHEMA_STATEMENTS, ...AGREEMENT_SCHEMA_STATEMENTS, ...JOURNAL_SCHEMA_STATEMENTS, ...DECISION_SCHEMA_STATEMENTS];
  const result = await db.batch(all.map(sql => db.prepare(sql)));
  if (result.length !== all.length || result.some(r => !r.success)) throw Error('product schema unavailable');
}
