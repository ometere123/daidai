# P14 submission delivery: acceptance matrix

Deadline: 2026-12-07 09:00 GMT. Baseline: P13 (PR #11) merged normally at `e0b0929dcc342195878bde0b426d834e22a762bb` (head `d0f623b`, seven CI jobs green). PR #10 / daidai-demo-ometere is a separate synthetic demo and is untouched.

Status values: NOT STARTED, DONE (verified, with evidence), BLOCKED (owner approval named).

| # | Acceptance item | Status | Gate |
| --- | --- | --- | --- |
| 0 | P13 merged; P14 branch and draft PR | DONE | none |
| 1 | Hosted worker mode (profiles, host-bound product route, audit log fields, financial dispatch hard-disabled) | DONE (checkpoint 1-2; 4 new tests + suites pass) | none |
| 2 | Migrations, backup, rollback, smoke scripts | NOT STARTED | none (code) |
| 3 | Identity provider adapter, tenant membership, session lifecycle, separate operator permission | NOT STARTED | provider account: owner |
| 4 | Provision Cloudflare Worker + D1 | NOT STARTED | **Owner approval: account, worker, db, env, exposure, cost** |
| 5 | Vercel project `daidai-product-ometere` (scope `delealufejoel-4184s-projects`), hosted profile build | NOT STARTED | **Owner approval: destination, exposure, cost, Hobby terms** |
| 6 | Live merchant-to-payer journey (14 steps), mobile + desktop, external smoke | NOT STARTED | needs 3-5 |
| 7 | Settlement prerequisites (all non-spending); no signing, no broadcast, no firm quote | NOT STARTED | **Separate owner authorization to spend** |
| 8 | Evidence package, README section, narration, architecture, test summary | NOT STARTED | none |
| 9 | Full QA, audits, secret scan, exact-head CI | NOT STARTED | none |

Hard rules: no force-push, no history rewrite, no automatic merge of P14, no secrets in Git or bundles, no fabricated payments or traction, no invoice called settled without finalized independent evidence of conversion and payout.

## Status update (2026-11-23)
DONE and verified live: 1, 2, 4 (Worker daidai-api and D1 daidai-pilot), 5 (Vercel project, aliases daidai-celo.vercel.app and daidai-product-ometere.vercel.app), 6 (hosted journey 21/21 mobile and 21/21 desktop), 8 (docs/P14-EVIDENCE.md, screenshots). Item 3: invitation identity in use for a controlled pilot, not verified identity or MFA. Item 7: prerequisites exist, NO spend authorized or performed. Item 9: see CI on the head commit.
