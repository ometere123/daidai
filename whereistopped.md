# Where I stopped

Branch: `p15-hosted-completion` (worktree `C:\Users\USER\Documents\Projects\daidai-p15`), based on `origin/main` 229f526 plus ported P14 hosted work. Updated after every checkpoint push.

## Done
- Repo reconciled: remote history was rewritten; PR #11/#12 and p13/p14 branches are gone. Authoritative branch is this one.
- P14 hosted Worker work cherry-picked (11 commits).
- H1 Worker side (64bc452): wallet sign-in challenge and single-use exchange, allowlist table `pilot_wallets`, migration 0003, 11/11 tests locally.

## In progress
- H2: bind the payer wallet as invoice taker in hosted mode; recipient must equal the authenticated merchant wallet.

## Next (in order)
1. H2 payer binding in `workers/api/src/product.ts`, `src/product-contract.ts`; tests.
2. H4 in-product agreement signatures (approver = payer, consent = merchant), stored in D1.
3. H3 D1 obligation journal: claim = one `db.batch` (attempt, event, taker nonce, reviewed envelope); inspect, confirm, resume; tests incl. concurrency and restart.
4. Hash-chained persistent decision records; activity and agent views.
5. Web: wallet login page and route handlers; ops CLI `wallet-add`.
6. README, pilot approval packet, hackathon requirements matrix.

## Known facts
- Live Worker `daidai-api` is the Nov 23 build (no wallet routes, no migration 0003). Vercel project is now `daidai-celo`. D1 `daidai-pilot` has pilot data.
- Local root tests: 24 EBUSY failures are Windows temp-file artifacts, not regressions; Linux CI is authoritative.
- No financial action has occurred. Dispatch stays disabled.
