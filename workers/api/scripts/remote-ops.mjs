// P14 operator CLI for the HOSTED D1. Operator authority = Cloudflare account credentials held by the owner (wrangler login);
// no HTTP route, invitation, browser session or wallet can grant it. Default is DRY RUN: prints the exact wrangler command.
// Nothing runs without --execute, and --execute additionally requires --approval <id> naming the owner's written approval.
//
//   node scripts/remote-ops.mjs <command> --env staging|production [--execute --approval <id>] [options]
//   commands:
//     migrate                                   apply migrations/*.sql (forward-only, once each)
//     backup  --out <file.sql>                  export the database (schema + data) before any migration or rollback
//     invite  --tenant <t> --viewer <v> [--merchant] [--ttl-minutes 15]
//                                               mint a single-use invitation (code printed once; only its SHA-256 is stored);
//                                               --merchant also grants the product merchant role for that tenant/viewer
//     revoke-sessions --tenant <t> --viewer <v> revoke every live session of one viewer
//     wallet-add --address <0x..> --role merchant|payer [--tenant <t>]
//                                               enroll a wallet in the pilot allowlist (explicit role and tenant binding)
//     wallet-revoke --address <0x..>            revoke the binding and every live session of that wallet
//     rollback                                  prints the rollback procedure (restore from a backup into a NEW database, repoint)
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const command = args[0];
const opt = name => { const i = args.indexOf('--' + name); return i < 0 ? undefined : args[i + 1]; };
const flag = name => args.includes('--' + name);
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const env = opt('env');
const die = m => { console.error(m); process.exit(2); };
if (!['migrate', 'backup', 'invite', 'revoke-sessions', 'rollback', 'wallet-add', 'wallet-revoke'].includes(command ?? '')) die('unknown command');
if (env !== 'staging' && env !== 'production') die('--env staging|production is required');
const dbName = env === 'production' ? 'daidai-pilot' : 'daidai-staging';
const execute = flag('execute');
if (execute && !/^[A-Za-z0-9._-]{4,64}$/.test(opt('approval') ?? '')) die('--execute requires --approval <owner approval id>');

function run(wranglerArgs) {
  const shown = 'npx wrangler ' + wranglerArgs.map(a => (/\s|'/.test(a) ? JSON.stringify(a) : a)).join(' ');
  if (!execute) { console.error('[dry run] ' + shown.replace(/(--command )"[^]*"/, '$1"<sql>"')); return 0; }
  return spawnSync('npx', ['wrangler', ...wranglerArgs], { stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1;
}
// The SQL goes through a temporary --file so no quoting or shell splitting can alter it (Windows shells split --command).
const sql = text => {
  if (!execute) return ['d1', 'execute', dbName, '--env', env, '--remote', '--command', '<sql>'];
  const dir = mkdtempSync(join(tmpdir(), 'daidai-ops-'));
  const file = join(dir, 'statement.sql');
  writeFileSync(file, text.endsWith(';') ? text : text + ';');
  process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } });
  return ['d1', 'execute', dbName, '--env', env, '--remote', '--yes', '--file', file];
};

if (command === 'migrate') process.exit(run(['d1', 'migrations', 'apply', dbName, '--env', env, '--remote']));
if (command === 'backup') {
  const out = opt('out') ?? die('--out <file.sql> is required');
  process.exit(run(['d1', 'export', dbName, '--env', env, '--remote', '--output', out]));
}
if (command === 'rollback') {
  console.log(`Rollback for ${dbName}:
 1. Stop traffic: set DAIDAI_APP_ENABLED=0 on the Vercel project (private routes return 404) and redeploy.
 2. Migrations are forward-only and additive; do not drop tables. Restore data only from a backup taken before the change:
    wrangler d1 create ${dbName}-restore ; wrangler d1 execute ${dbName}-restore --remote --file <backup.sql>
 3. Point the Worker env at the restored database id, deploy, run smoke, then re-enable the app.
 4. Invoice revisions, signatures and attempt lineage are append-only by trigger; never edit them to "undo" a change.`);
  process.exit(0);
}
if (command === 'invite') {
  const tenant = opt('tenant'), viewer = opt('viewer'), ttl = Number(opt('ttl-minutes') ?? 15);
  if (!idPattern.test(tenant ?? '') || !idPattern.test(viewer ?? '')) die('valid --tenant and --viewer are required');
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 24 * 60) die('--ttl-minutes must be 1..1440');
  const code = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(code).digest('hex');
  const now = Date.now();
  const statements = [`INSERT INTO viewer_invitations (code_sha256, tenant_id, viewer_id, created_at_ms, expires_at_ms) VALUES ('${hash}', '${tenant}', '${viewer}', ${now}, ${now + ttl * 60_000})`];
  if (flag('merchant')) statements.push(`INSERT OR IGNORE INTO product_merchants VALUES ('${tenant}', '${viewer}')`);
  const status = run(sql(statements.join(';\n')));
  if (status === 0 && execute) { console.error(`invitation for ${tenant}/${viewer} expires in ${ttl} minutes (single use, shown once):`); console.log(code); }
  else if (!execute) console.error('[dry run] no code generated for output; run with --execute --approval <id>');
  process.exit(status);
}
if (command === 'wallet-add') {
  const address = (opt('address') ?? '').toLowerCase(), role = opt('role');
  if (!/^0x[0-9a-f]{40}$/.test(address) || /^0x0+$/.test(address)) die('a valid --address is required');
  if (role !== 'merchant' && role !== 'payer') die('--role merchant|payer is required');
  const tenant = opt('tenant') ?? 't-' + address.slice(2);
  if (!idPattern.test(tenant)) die('invalid --tenant');
  process.exit(run(sql(`INSERT OR IGNORE INTO pilot_wallets (address, tenant_id, role, added_at_ms, revoked_at_ms) VALUES ('${address}', '${tenant}', '${role}', ${Date.now()}, NULL)`)));
}
if (command === 'wallet-revoke') {
  const address = (opt('address') ?? '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) die('a valid --address is required');
  const now = Date.now();
  process.exit(run(sql(`UPDATE pilot_wallets SET revoked_at_ms = ${now} WHERE address = '${address}' AND revoked_at_ms IS NULL;\nUPDATE viewer_sessions SET revoked_at_ms = ${now} WHERE viewer_id = '${address}' AND revoked_at_ms IS NULL`)));
}
if (command === 'revoke-sessions') {
  const tenant = opt('tenant'), viewer = opt('viewer');
  if (!idPattern.test(tenant ?? '') || !idPattern.test(viewer ?? '')) die('valid --tenant and --viewer are required');
  process.exit(run(sql(`UPDATE viewer_sessions SET revoked_at_ms = ${Date.now()} WHERE tenant_id = '${tenant}' AND viewer_id = '${viewer}' AND revoked_at_ms IS NULL`)));
}
