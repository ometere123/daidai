# P14 owner approval requests (nothing below has been created)

Observed read-only: Vercel CLI 65.3.1 logged in as `delealufejoel-4184`; project `daidai-product-ometere` does **not** exist (`vercel project inspect` fails; only `daidai-demo-ometere` exists). Wrangler 4.167.0 logged in as the account below.

## A. Cloudflare (Worker + D1)
| Item | Exact value |
| --- | --- |
| Account | `Delealufejoel@gmail.com's Account`, id `ee6e81060aab737063fa178982e86d4f` |
| Worker | `daidai-api` (env `production`, profile `production`), URL `https://daidai-api.<account-subdomain>.workers.dev` (assigned by Cloudflare) |
| D1 database | `daidai-production`, migrations `0001_core.sql`, `0002_product.sql` (forward-only), backup exported first |
| Exposure | Public internet URL, but every route requires a service HMAC signature (only the Vercel server holds the key), no CORS, uniform 401/404 bodies, `Origin`-bearing requests rejected, `Cache-Control: no-store`. Financial dispatch disabled: no signing, approval, or broadcast code path exists in the Worker |
| Secrets | `DAIDAI_SERVICE_KEYS` (generated locally, set with `wrangler secret put`, never committed) |
| Cost | $0 on the Workers Free and D1 Free plans (Free limits apply; hard stops, no overage billing). No paid plan, no add-ons |
| Reversibility | `wrangler delete` the Worker and D1 database; data is pilot data only |

## B. Identity (no third-party account needed)
Recommendation: **operator-issued single-use invitations** (already implemented, SHA-256-at-rest, TTL <= 24 h in the CLI, session idle + absolute expiry, rotation and revocation). Merchant = tenant membership with the `product_merchants` role; payer = invited viewer who redeems a revocable share link. Operator authority = Cloudflare credentials held by the owner (`scripts/remote-ops.mjs`), never an HTTP route or browser identity. Reason: zero provider cost, no OAuth consent screens, fully testable, and appropriate for a controlled pilot. Trade-off: no self-service sign-up; each pilot user needs an invite from the owner. A social/OIDC provider can be added later behind the same session table.

## C. Vercel
| Item | Exact value |
| --- | --- |
| Scope / project | `delealufejoel-4184s-projects` / new project `daidai-product-ometere`, root `apps/web`, Node 22, include files outside root |
| URL | `https://daidai-product-ometere.vercel.app`, Production, publicly reachable |
| Env (server only) | `DAIDAI_APP_ENABLED=1`, `DAIDAI_HOSTED_PRODUCT=1`, `DAIDAI_FINANCIAL_DISPATCH=disabled`, `DAIDAI_API_BASE_URL=<Worker URL>`, `DAIDAI_SERVICE_KEY_ID`, `DAIDAI_SERVICE_KEY` (secret). `DAIDAI_PUBLIC_RELEASE` unset |
| Public vs private | `/`, `/agent`, `/proof`, `/demo` public. `/login`, `/invoices*`, `/pay`, `/activity` require a Worker-validated session |
| Cost | $0 on Hobby. **Terms flag:** Hobby is for personal, non-commercial use. A hackathon pilot with no revenue, no customers and financial dispatch disabled appears within that; processing real customer payments would not. This is your call, and I will not upgrade or purchase anything |

## D. First real settlement (separate, later)
Requires your explicit authorization of: firm Textile quote request, wallet signature, exact USDt cap, recipient, and spend. Not requested now.
