// Independent verification of an exported Daidai decision history. No network, no credentials, no Daidai code running.
//   node --experimental-strip-types scripts/verify-decision-chain.mjs <decisions.json>
// The file is a JSON array of the records returned by the product API for one obligation (fields: seq, tenantId, invoiceId,
// digest, attemptId, rule, decision, reason, nextAction, evidenceSource, inputs, observedAtMs, prevHash, hash).
// Exit 0 only if the hash chain is intact. The chain proves the stored history is internally consistent (nothing edited,
// removed, inserted or reordered). It is not a signature and does not prove who wrote the records.
import { readFileSync } from 'node:fs';
import { verifyDecisionChain } from '../src/decision-chain.ts';

const path = process.argv[2];
if (!path) { console.error('usage: verify-decision-chain.mjs <decisions.json>'); process.exit(2); }
const rows = JSON.parse(readFileSync(path, 'utf8'));
if (!Array.isArray(rows)) { console.error('expected a JSON array'); process.exit(2); }
const verdict = verifyDecisionChain(rows);
if (verdict.ok) { console.log(`OK: ${verdict.length} records, tip ${verdict.tip}`); process.exit(0); }
console.error(`BROKEN at record ${verdict.at}: ${verdict.reason}`);
process.exit(1);
