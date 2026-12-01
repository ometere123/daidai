# Deployment request for the hosted pilot (nothing below has been done)

Verified current state (read-only, 2026-12-01): Vercel project `daidai-celo` (scope `delealufejoel-4184s-projects`) serves `main` d8373ab in the closed public profile (`/invoices` returns 404). Cloudflare Worker `daidai-api` is the 2026-11-23 build (hosted mode; no wallet routes) and D1 `daidai-pilot` holds pilot data from the earlier invitation tests and migrations 0001 and 0002.

Approval is requested for these exact steps, in this order, on existing free-tier resources only:

1. **Additive migrations** `0003_wallet_auth`, `0004_agreements`, `0005_journal`, `0006_decisions` on D1 `daidai-pilot`. Forward-only, create-if-absent, no data changed or deleted. Backup first: `node workers/api/scripts/remote-ops.mjs backup --env production --out <file>`.
2. **Redeploy Worker `daidai-api`** from this branch. Financial dispatch stays hard-disabled (`DAIDAI_FINANCIAL_DISPATCH=disabled`); the product API exposes no claim, handoff or send operation.
3. **Enroll pilot wallets** with the operator CLI (new command to be run by the owner): each wallet is bound to a role and tenant. Until a wallet is enrolled it cannot sign in.
4. **Vercel `daidai-celo`:** set `DAIDAI_APP_ENABLED=1`, `DAIDAI_HOSTED_PRODUCT=1` and `DAIDAI_FINANCIAL_DISPATCH=disabled`, remove `DAIDAI_PUBLIC_RELEASE=1`, then deploy the branch. This opens the authenticated routes on a public URL (sign-in needs an enrolled wallet).
5. **Owner housekeeping already recorded in `PROGRESS.md`:** delete the five leftover production variables from the untraced deployment and rotate the service key if it was real (the Worker secret `DAIDAI_SERVICE_KEYS` and the Vercel `DAIDAI_SERVICE_KEY` must then be set to the same new value).

Exposure: public HTTPS Vercel URL; Worker URL public but every route requires service HMAC and a valid session. Cost: none beyond free tiers (Vercel Hobby is personal and non-commercial use). Reversal: set `DAIDAI_APP_ENABLED=0` and redeploy; revoke wallets with the operator CLI.

Not requested: any wallet funding, approval, signature, firm quote, conversion or payout.
