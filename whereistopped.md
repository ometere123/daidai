# Where I stopped

Branch: `p15-hosted-completion` (worktree `C:\Users\USER\Documents\Projects\daidai-p15`), based on `origin/main` 229f526 plus ported P14 hosted work. Updated after every checkpoint push.

## Done
- Repo reconciled: remote history was rewritten; PR #11/#12 and p13/p14 branches are gone. Authoritative branch is this one.
- P14 hosted Worker work cherry-picked (11 commits).
- H1 Worker side (64bc452): wallet sign-in challenge and single-use exchange, allowlist table `pilot_wallets`, migration 0003, 11/11 tests locally.

## Done (cont.)
- H2: hosted mode binds payer as taker (digest includes payer), recipient = authenticated wallet, approver = payer; only the named payer wallet can redeem a share. 5/5 tests (h2-payer-binding).

- H4: in-product agreement. Payer signs invoice approval (via share code), merchant signs recipient consent, both over the exact digest with audience; stored immutably in D1 table agreements (migration 0004). 5/5 tests (h4-agreement).

- H3: hosted D1 obligation journal (workers/api/src/d1-journal.ts, shared src/journal-core.ts, migration 0005). Claim = one db.batch (attempt, nonce reservation, reviewed envelope, event). 9/9 tests (h3-d1-journal): atomic rollback, 8-way concurrent claim yields one, tenant isolation, crash/restart across Miniflare restarts, unknown outcome, not-final pending, interruption recovery to SETTLED, tamper/reorg/expiry blocks. Settlement path (settlement-review, textile) made Worker-safe (no node:sqlite import).

- Decisions: persistent hash-chained agent decisions (src/decision-chain.ts, workers/api/src/d1-decisions.ts, migration 0006), recorded automatically by the D1 journal at import, claim, refusal, handoff, unknown, confirm, resume, settlement. Tests H3-10..12: full recovery history reads back as a verifiable 10-record chain; edit/remove/reorder detected; triggers block update/delete; concurrent appends cannot fork. The chain is tamper-evident, NOT signed by the registered agent key.
- PR: https://github.com/ometere123/daidai/pull/2 (draft, base main).

- Product API: read-only `obligation` and explicit `obligation-import` (needs both signatures) return journal state, next action and the verifiable decision chain to the merchant and to the named payer (via share code). No claim/dispatch/sign operation exists in the product API. 2/2 tests (h5-obligation).

- Web (typechecks, builds, p14 3/3, model 4/4, p105 5/5, full-stack journey 30/30 locally): wallet login (login/wallet-login.tsx, /api/session/wallet), hosted invoice form (payer wallet; recipient = signed-in wallet via __Host-daidai_wallet cookie), /api/agreement + AgreementPanel (both parties sign from their wallets), ObligationPanel (state, next action, decision history) on merchant detail and payer review. Hosted-only (DAIDAI_HOSTED_PRODUCT=1 on Vercel). NOT yet exercised in a real browser with a real wallet or against a deployed hosted Worker.

- Docs written: docs/SUBMISSION-MATRIX.md (from the official event page; Stablecoin Corridors track requires >=1 tagged mainnet Textile conversion and a payout to an outside recipient: NOT met), docs/PILOT-APPROVAL-PACKET.md, docs/DEPLOYMENT-REQUEST.md. Operator CLI gained wallet-add and wallet-revoke (dry-run by default). Standalone check: scripts/verify-decision-chain.mjs.
- Journal split: product API imports only d1-journal-read.ts (import + read). Claim/handoff/confirm/resume live in d1-journal.ts and are NOT in the Worker bundle (bundle guard test strengthened in adversarial.test.ts, passes).

## State at stop
- Last verified before the split: h1 11/11, h2 5/5, h4 5/5, h5 2/2, h3 12/12, p14-hosted 4/4. After the split I only re-ran typecheck and the bundle guard; the full journal suites were started and then stopped, so RE-RUN them (h3, h5, h4, h2, h1, p14-hosted, p11, worker, composition).
- CI (PR #2): an earlier run failed on the bundle guard (fixed by the split) and a schema-count test (fixed). Latest push not yet confirmed green; check PR #2.
- README NOT rewritten yet. Nothing deployed. No financial action.

## Next
1. Re-run the suites above; check PR #2 CI; fix anything red.
2. Rewrite README (evidence-first, honest status) and add docs index.
3. Owner decisions: docs/DEPLOYMENT-REQUEST.md and docs/PILOT-APPROVAL-PACKET.md.
- NOT built (needs provider URLs, Textile access, owner approval): claim/handoff/confirm routes, firm RFQ, live RPC readiness. The D1 journal supports them; they are not exposed.

## Next (in order)
4. Hash-chained persistent decision records; activity and agent views.
5. Web: wallet login page and route handlers; ops CLI `wallet-add`.
6. README, pilot approval packet, hackathon requirements matrix.

## Known facts
- Live Worker `daidai-api` is the Nov 23 build (no wallet routes, no migration 0003). Vercel project is now `daidai-celo`. D1 `daidai-pilot` has pilot data.
- Local root tests: 24 EBUSY failures are Windows temp-file artifacts, not regressions; Linux CI is authoritative.
- No financial action has occurred. Dispatch stays disabled.
