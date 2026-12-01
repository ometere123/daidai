// Generates the remote D1 migration files from the same statement lists the tests and local scripts apply.
//   node --experimental-strip-types scripts/gen-migrations.mjs          writes migrations/*.sql
//   node --experimental-strip-types scripts/gen-migrations.mjs --check  exits 1 if the files drifted
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { READ_SCHEMA_STATEMENTS, SESSION_COLUMNS, AUTH_SCHEMA_STATEMENTS } from '../src/d1-schema.ts';
import { LINEAGE_SCHEMA_STATEMENTS } from '../../../src/lineage-schema.ts';
import { createLaunchRate } from '../src/launch-rate.ts';
import { PRODUCT_SCHEMA_STATEMENTS } from '../src/product-schema.ts';
import { WALLET_SCHEMA_STATEMENTS } from '../src/wallet-schema.ts';
import { AGREEMENT_SCHEMA_STATEMENTS } from '../src/agreement-schema.ts';
import { JOURNAL_SCHEMA_STATEMENTS } from '../../../src/journal-core.ts';
import { DECISION_SCHEMA_STATEMENTS } from '../src/d1-decisions.ts';

const join = list => list.map(s => s.trim().replace(/;$/, '') + ';').join('\n\n') + '\n';
const files = {
  '0001_core.sql': '-- Daidai core schema (generated; do not edit). Forward-only; applied once by `wrangler d1 migrations apply`.\n\n' + join([
    ...READ_SCHEMA_STATEMENTS, ...LINEAGE_SCHEMA_STATEMENTS,
    ...SESSION_COLUMNS.map(c => `ALTER TABLE viewer_sessions ADD COLUMN ${c}`),
    ...AUTH_SCHEMA_STATEMENTS, createLaunchRate]),
  '0002_product.sql': '-- Daidai product schema (generated; do not edit).\n\n' + join(PRODUCT_SCHEMA_STATEMENTS),
  '0003_wallet_auth.sql': '-- Daidai wallet sign-in schema (generated; do not edit).\n\n' + join(WALLET_SCHEMA_STATEMENTS),
  '0004_agreements.sql': '-- Daidai in-product agreement schema (generated; do not edit).\n\n' + join(AGREEMENT_SCHEMA_STATEMENTS),
  '0005_journal.sql': '-- Daidai hosted obligation journal schema (generated; do not edit).\n\n' + join(JOURNAL_SCHEMA_STATEMENTS),
  '0006_decisions.sql': '-- Daidai agent decision records (generated; do not edit).\n\n' + join(DECISION_SCHEMA_STATEMENTS),
};
const check = process.argv.includes('--check');
let drift = false;
for (const [name, text] of Object.entries(files)) {
  const path = fileURLToPath(new URL('../migrations/' + name, import.meta.url));
  if (check) { if (!existsSync(path) || readFileSync(path, 'utf8').replace(/\r\n/g, '\n') !== text) { console.error('drift: ' + name); drift = true; } }
  else writeFileSync(path, text);
}
if (check && drift) process.exit(1);
