# Daidai visual revamp: "The Ledger"

Branch `p14-revamp` (draft PR into `p14-submission-delivery`). Not deployed. Design authority: `apps/web/style.md`.

## 1. Audit (what the product is)
Daidai issues exact-amount stablecoin invoices on Celo: a merchant commits an exact cNGN amount and a hard USDt cap, a payer reviews them, and settlement is only ever shown as settled with finalized evidence of both conversion and payout. It is a hybrid: a public evidence site (`/`, `/agent`, `/proof`, `/demo`) plus an authenticated workspace (`/login`, `/invoices`, `/invoices/new`, `/invoices/[id]`, `/pay`, `/activity`). The most important actions are creating an invoice, reviewing a payment link, and verifying the public evidence. The old identity (Ink and Brass, Schibsted Grotesk, a diamond-dot wordmark) was competent but generic, and its navigation was a bare row of links with no footer. Functionality, copy that tests rely on, form labels, routes, the gate and all security headers were preserved.

## 2. Research (what was actually inspected)
Framer Marketplace (`framer.com/marketplace/templates/`): I read the detail pages of six templates (Berg&Berg, Metrivo, Marble, Openbrief, Nouva, Snapline) and opened live previews of three (Openbrief, Berg&Berg, Metrivo; the previews begin with preloaders, which I noted as an anti-pattern). Three strongest references:

| Reference | Link | What makes it distinctive | Strongest principle | What translates | What does not fit | Our reinterpretation |
| --- | --- | --- | --- | --- | --- | --- |
| Berg&Berg | https://www.framer.com/marketplace/templates/berg-berg/ (preview https://bergberg.framer.website/) | Paper-and-ink palette, one neutral type family, tiny metadata pinned to the viewport edges (city, live clock, MENU +), a full-screen menu | Frame the content with quiet utility metadata at the edges | Edge-pinned status row; full-screen menu | Image-led portfolio, slow preloader | A micro-row of public chain facts (network, agent id, pilot status) above the header; a typographic full-height menu sheet |
| Metrivo | https://www.framer.com/marketplace/templates/metrivo-untangle/ (preview https://metrivo.framer.website/) | Calm single-hue field; the hero shows the mechanism (messy requests converging on one node); footer wordmark fitted edge to edge | Explain the product by showing how it works | Mechanism-first hero; edge-to-edge footer wordmark | Glow, 3D tilt, looping dashboard with invented numbers | The "slip": committed terms beside a "Not settled" stamp, labelled as an illustration; an oversized fitted footer wordmark |
| Openbrief | https://www.framer.com/marketplace/templates/openbrief/ (preview https://ovo-openbrief.framer.website/) | Grotesk headline with one italic serif word; compact floating header; light and dark | One typographic gesture carries the personality | The single italic word | Stock landscape photography, consulting copy | Instrument Serif display with one italic word (*USDt*); no imagery at all |

Other libraries and galleries named in the brief (fontsinuse, are.na, siteinspire, recent.design, realtimecolors, shadcn, 21st.dev, tweakcn, the skill repositories) were **not** crawled in depth in this session. Component foundations used: Radix Dialog (already a dependency, MIT) for the mobile menu. Fonts: Instrument Serif, Instrument Sans, IBM Plex Mono, all SIL OFL 1.1 via `@fontsource` packages. No Framer asset, image or layout was copied.

## 3. Three directions, one choice
- **A. The Ledger (chosen):** warm paper, near-black ink, hairline rules, serif display, mono data, one highlighter-yellow mark, status as stamps. Expresses the product's actual promise (exactness, auditability, honest "Not settled").
- **B. Switchyard:** dark graphite, signal orange, industrial labelling. Strong but reads as infrastructure tooling and makes the "unsettled" state a warning rather than a first-class object.
- **C. Cartographic Swiss:** cool white, cobalt, strict grid. Clean, but close to generic fintech.

## 4. Layout and navigation specification (written before implementation)
- **Header:** a pinned micro-row (Celo Mainnet 42220, Agent #10103 link, Non-spending pilot) over a static 72px bar with a double-rule bottom edge. Wordmark left; two link groups (product: Invoices, Pay, Activity; evidence: Agent, Proof, Demo) divided by a hairline; Sign in at the right, replaced by a quiet "Signed in" tag inside the workspace. Active link gets a 3px mark bar. The bar is static, not sticky, because the demo workspace has its own sticky bars and focus must never sit under two layers.
- **Mobile (under 960px):** the links collapse to a Menu button; it opens a top sheet (Radix Dialog) with six large numbered serif links, one-line notes, a Sign in button and the pilot disclaimer. Escape closes; focus is trapped and returned; scroll is locked; it closes on navigation.
- **Footer:** ink block with the claim line and the pilot disclaimers, three groups (Product, Evidence, chain facts), then an edge-to-edge fitted wordmark and the copyright. No invented social, contact or legal links.
- **Landing:** asymmetric 7/5 hero (headline and one primary action plus a text link; the slip), a six-row rulebook table, a two-column "two proofs" statement, an evidence index list, a closing action. No three-card grids.
- **Agent and Proof:** editorial split (sticky small label left, content right) with ledger lists and fact tables.
- **Workspace:** same container grid as the header; panels become squared slips; terms become ledger fact tables; the six rule outcomes become a single ledger with stamps instead of six boxes.

## 5. Visual critique and fixes
Round 1 (first full capture at three widths):
1. Footer wordmark dots were huge floating yellow squares detached from the letters. Fixed: footer-specific dot size and position.
2. Below-the-fold sections vanished in full-page captures because the scroll reveal animated opacity. Fixed: reveals now translate only; nothing is ever transparent.
3. Signed-in visitors still saw a Sign in button. Fixed: the header shows "Signed in" on workspace routes.
4. Workspace content was misaligned with the header grid and the Sign out button inherited the mono, uppercase topbar type. Fixed: shared container and a sans button.
5. The six rule outcomes were six identical boxes. Fixed: one ledger with outcome stamps and a status edge.

Round 2: merchant actions were stacked with large gaps (now a grouped action row, with Cancel set apart and explained); a full-width wallet button stretched across the panel (now left-aligned); the menu highlight spanned the whole row (now the word only). A full-stack test also caught that placing the registration transaction hash in the global footer put a 64-hex string into private page payloads and failed the cross-tenant check, so the footer links to the Proof page instead; the assertion was not touched.

Round 3 after these fixes: no further material defects found at 390, 820 and 1440 px.

## 6. Verification (all run on this branch)
| Check | Result |
| --- | --- |
| Web typecheck, production build | pass |
| Gate tests (`test:p14`), model tests, P10.4 | 3/3, 4/4, 3/3 |
| P10.5 authenticated flow suite | 5/5 |
| Fixture browser suite (demo build, includes the sticky-bar focus-occlusion test) | 14/14 |
| P13 public-route smoke at 375 and 1440 px | pass, zero wallet calls |
| Full-stack merchant to payer journey (real local D1, Worker, Next.js, Chromium) at 1440 px and 390 px | 30/30 and 30/30 |
| Mobile menu in a real browser (`scripts/p15-menu-check.mjs`) | 13/13: dialog name, focus trap and return, Escape, scroll lock, six routes, current page, closes on navigation |
| axe-core WCAG 2.1 A and AA on `/`, `/agent`, `/proof`, `/login`, `/demo` at 390 and 1440 px | 0 violations (includes colour contrast) |
| Horizontal overflow at 390, 820, 1440 px on every public route | none |

Not verified: axe was not run on the authenticated pages; 320 px was covered by the existing fixture test only for `/demo`; reduced-motion behaviour was reasoned from the CSS, not exercised in a browser; the redesign is not deployed, and the hosted journey scripts have not been re-run against it.

Screenshots: `docs/p15-screenshots/final/` (public, desktop, tablet and mobile, plus the open mobile menu), `final-app-desktop/` and `final-app-mobile/` (authenticated pages), `round1/` (first pass). The pre-revamp hosted screenshots are in `docs/p14-screenshots/` for comparison.

## 7. Files changed
New: `apps/web/style.md`, `app/chrome.css`, `app/nav-links.ts`, `app/site-header.tsx`, `app/site-footer.tsx`, `scripts/p15-shots.mjs`, `scripts/p15-menu-check.mjs`, `scripts/p15-a11y.mjs`, this file, screenshots.
Rewritten: `app/layout.tsx` (fonts, header, footer), `app/page.tsx`, `app/agent/page.tsx`, `app/proof/page.tsx`, `app/login/page.tsx`, `app/decision-records.tsx`, `app/product-site.css`.
Edited: `app/daidai.css` (tokens, type roles, focus, buttons, inputs, wordmark), `app/ui.tsx` (comment), `app/(app)/layout.tsx`, `app/(app)/product-ui.tsx`, `app/(app)/merchant/[id]/page.tsx`, `app/demo/page.tsx`, `apps/web/package.json` and lockfile (three fonts added, two removed), `workers/api/scripts/e2e-product.mjs` (optional screenshot hooks).
Removed: `app/site-nav.tsx`.
