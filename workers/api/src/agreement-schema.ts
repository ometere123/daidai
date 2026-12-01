/**
 * In-product agreement (H4): the payer signs the invoice approval and the merchant signs the recipient consent, each with
 * eth_signTypedData_v4 from their own wallet over the exact committed digest. Rows are immutable and never deleted; a
 * signature that does not verify for the stated role, signer and digest is never inserted. Shipped as migration 0004.
 */
export const AGREEMENT_SCHEMA_STATEMENTS: readonly string[] = Object.freeze([
  `CREATE TABLE IF NOT EXISTS agreements (
  tenant TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  role TEXT NOT NULL CHECK (role IN ('invoice approval', 'recipient consent')),
  signer TEXT NOT NULL, signature TEXT NOT NULL, audience TEXT NOT NULL, signed_at_ms INTEGER NOT NULL,
  PRIMARY KEY (tenant, id, revision, role),
  FOREIGN KEY (tenant, id, revision) REFERENCES product_revisions (tenant, id, revision)
)`,
  `CREATE TRIGGER IF NOT EXISTS agreements_no_update BEFORE UPDATE ON agreements BEGIN SELECT RAISE(ABORT, 'agreements are immutable'); END`,
  `CREATE TRIGGER IF NOT EXISTS agreements_no_delete BEFORE DELETE ON agreements BEGIN SELECT RAISE(ABORT, 'agreements are retained'); END`,
]);
