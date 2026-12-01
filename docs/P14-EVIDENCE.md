# Daidai P14 submission evidence

Product URL: https://daidai-celo.vercel.app (an alias of the Vercel deployment `daidai-product-ometere`; the same URL `https://daidai-product-ometere.vercel.app` also serves it).
Worker: https://daidai-api.delealufejoel.workers.dev (Cloudflare account `ee6e81060aab737063fa178982e86d4f`, free tier).
D1: `daidai-pilot`, id `c86052c4-e2cf-4d82-9c06-c5815c2ae567`, migrations `0001_core.sql` and `0002_product.sql`.
Celo agent: ERC-8004 id **10103** (registration record: `P08B23-REGISTRATION-OUTCOME.md`; live observation on `/agent` and `/proof`).
Status: **non-spending pilot.** No wallet funding, approval, signature, firm quote, conversion, payout or broadcast has happened, and none is enabled. Nothing is settled.

## Why Celo, and why agentic settlement
A merchant invoicing in Nigerian naira needs the recipient to receive an exact cNGN amount while the payer funds it in USDt. Celo carries both stable assets natively, has low fees and fast finality, so the full path (USDt in, exact cNGN out) can be checked on one chain by independent reads. The agent is essential because "exact output within a cap" is a decision made per invoice at execution time, against a fresh firm quote, under rules that must be inspectable and bounded: committed terms, fee-inclusive USDt cap, recipient consent, fresh quote, simulation, one durable attempt, and independent finalized evidence of both legs. A registered on-chain agent identity (10103) makes those rules public and attributable instead of an opaque backend script.

## What is live and verified (hosted, real browsers)
Production deployment: commit `1d9ca606fbc324a7adaf53c899e8559713822574` (Vercel deployment `daidai-product-ometere-q1b8rmos2`, deployed via the Vercel CLI; the Vercel plugin lacked team authorization and was not used). Re-verification after that redeploy: desktop 21/21, mobile 21/21, Worker smoke 12/12, live indicative quote shown.
Script: `workers/api/scripts/hosted-journey.mjs`, run against https://daidai-celo.vercel.app with operator-issued single-use invitations.

| Run | Result |
| --- | --- |
| Mobile 390x844 (includes persistence check of the earlier desktop invoice) | 21/21 |
| Desktop 1440x900 (includes persistence check of the earlier mobile invoice) | 21/21 |
| Earlier mobile run, before two assertions were corrected to accept the truthful empty-activity text | 18/20, then 21/21 after the assertion fix (the page behaviour was unchanged) |

Verified in each run: anonymous redirect to login; merchant sign-in; draft, revision and commit with an exact 1500 cNGN target and a 64-hex digest; append-only history (revisions 1-4 visible); cross-origin mutation refused (403); revocable share link with the capability in the URL fragment; a merchant from another tenant gets 404 with no data; a payer gets 404 on merchant history; the payer, signed in separately, sees the committed amount and recipient; share revocation takes effect immediately; cancellation keeps committed history and removes edit controls; private pages are no-store; no service key id or share capability in browser HTML; zero wallet-provider calls.

Hosted Worker security smoke (`workers/api/scripts/hosted-smoke.mjs`): 12/12. Unsigned, wrong-key, stale, replayed and browser-Origin requests are refused (401); signed health reports read-only with execution disabled; unknown viewer sessions get uniform 404; invalid invitations get uniform 403.

Textile: the payer page showed a validated **indicative** quote (source "Textile FX preview, no liquidity reservation or executable order"): 1,500 cNGN costs 1.030677 USDt before fee plus 0.000206 USDt fee, 1.030883 USDt all-in, inside the 1.1 USDt cap ("Exact output and all-in cap: met"). It is indicative only; "Quote expiry and liquidity" stays unresolved until a firm quote exists. If the source fails the page shows "Quote unavailable"; there is no synthetic substitute.

Screenshots (privacy-safe: test addresses only, no invitation codes, no tokens): `docs/p14-screenshots/` (desktop and mobile: login, merchant invoices, new invoice, committed invoice, payer review, both activity pages).

## Not verified / known limits
- `/activity` lists authoritative settlement projections. Product invoices created in the pilot do not yet appear there, so it truthfully shows "No settlement observations". Status for pilot invoices is on the invoice detail (merchant) and payer review pages.
- Persistence was verified across separate browser sessions and across a redeploy: after redeploying commit 1d9ca60 with the Vercel CLI (deployment q1b8rmos2), a new session re-read the invoice created before the redeploy, with its full immutable history.
- Invitations are operator-issued single-use codes. They do not prove real-world identity and are not MFA. Operator authority is the owner's Cloudflare login through `scripts/remote-ops.mjs`; there is no operator HTTP route.
- Hobby plan terms: personal, non-commercial, non-spending pilot only.
- Windows-only local test artifacts (`adversarial` EBUSY on temp-file cleanup, a hanging `d1-lineage` run) are not reproduced in Linux CI, where all seven jobs pass.

## Settlement state machine and rules
Authoritative rule outcomes are rendered on `/agent` and in the payer review. In order: exact output and all-in cap; quote expiry and liquidity; invoice approval and recipient consent; wallet, gas and allowance; separate finalized conversion and payout; duplicate and unknown attempt protection. An invoice is "settled" only with independent finalized evidence of both conversion and payout; an unknown outcome blocks any new attempt until authoritative reconciliation. No automatic retries.

## Three-minute narration
0:00 Daidai issues cNGN invoices a merchant can trust: the payer funds in USDt, the recipient gets an exact amount. 0:20 Merchant signs in with an invitation, creates an invoice for exactly 1,500 cNGN with a 1.10 USDt all-in cap, saves a revision, then commits; the terms are now an immutable digest. 0:55 The merchant shares a link whose secret never leaves the URL fragment, and can revoke it. 1:15 The payer signs in separately, opens the link and sees the committed terms, the recipient, and a live indicative Textile price: 1.030883 USDt all-in, inside the cap, clearly marked as not a reservation. 1:50 Another merchant and the payer cannot read the merchant's history. 2:05 `/agent` shows registered Celo agent 10103 and its bounded rules; `/proof` separates registration evidence from settlement evidence, and says no conversion or payout has been published. 2:35 Every settlement rule is unresolved on purpose: nothing spends until the owner separately authorizes a firm quote, signature and funds, and nothing is called settled without finalized evidence of both legs.

## Architecture
Browser -> Vercel (Next.js, server-only service key, session cookie `__Host-`, CSRF Origin check, proxy route gate) -> Cloudflare Worker (HMAC service auth, D1 durable nonces, D1 shared rate limit, session validation, tenant authorization, host-bound product route, no CORS, no-store, structured audit lines without secrets, financial dispatch hard-disabled) -> D1 `daidai-pilot` (append-only revisions by trigger, hashed invitations and shares, idempotent operation keys). Read-only Celo (Forno, Ankr) observations feed `/agent` and `/proof`.

## Settlement readiness (not authorized, not executed)
Prerequisites implemented as code or checks: token identities, commitment digest, fee-inclusive cap, consent gating, quote freshness, envelope validation, exact-call simulation, durable unique attempt claim, independent observation, separate payout authorization, unknown-outcome reconciliation. Still required from the owner before any spend: explicit authorization of the recipient, USDt cap, funded wallet, approval, firm Textile quote and signature.
