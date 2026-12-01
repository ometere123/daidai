# Daidai style contract: "The Ledger"

This file is the design authority for `apps/web`. Tokens live in `app/daidai.css` (`@theme`) and `app/chrome.css`. Nothing may be styled outside these values without amending this file.

## 1. Concept
Daidai's product is a *committed amount*: an exact cNGN figure and a hard USDt cap, written down before anything moves. The interface is a ledger and a trade slip, not a SaaS landing page. Warm paper stock, near-black ink, hairline rules, tabular figures, one highlighter-yellow mark used the way an accountant marks a line they have checked. Status is told in words and stamps, never in glow. Nothing is shown as settled unless the evidence says so.

Three directions were evaluated (see `docs/P15-REVAMP.md`): A) Ledger (chosen), B) Switchyard (dark industrial graphite and orange), C) Cartographic Swiss (cool white and cobalt). A won because it expresses the product's actual promise (exactness, auditability, honesty about unsettled state) and is the only one that makes "NOT SETTLED" a designed object rather than a warning banner.

## 2. Three references, five lines each
**Berg&Berg** (framer.com/marketplace/templates/berg-berg)
- Space: huge calm margins; content sits on the edges of the viewport.
- Type: one neutral grotesk (Switzer), tiny uppercase metadata, large names.
- Contrast: paper and ink, no accent noise.
- Composition: utility labels pinned to edges (city, live clock, MENU +) frame a central focus.
- Details: full-screen menu, counter and progress hairline. (Its slow preloader is rejected.)

**Metrivo** (framer.com/marketplace/templates/metrivo-untangle)
- Space: airy sections with one idea each.
- Type: friendly grotesk, large calm headline.
- Contrast: restrained single-hue field.
- Composition: the hero *shows the mechanism* (messy inputs converge on one node).
- Details: floating compact nav bar, footer wordmark that fits edge to edge. (Glow, 3D tilt and fake dashboards are rejected.)

**Openbrief** (framer.com/marketplace/templates/openbrief)
- Space: confident, uncluttered hero with room to read.
- Type: grotesk headline with one italic serif word as the single gesture.
- Contrast: soft light/dark pair.
- Composition: left-weighted headline, compact floating header.
- Details: low-key pill label above the headline. (Stock landscape photography is rejected.)

## 3. Typography
| Role | Family | Weight | Notes |
| --- | --- | --- | --- |
| Display | Instrument Serif | 400, italic 400 | Headlines, big figures, one italic word per headline |
| UI and body | Instrument Sans (variable) | 400, 500, 600, 700 | Body, controls, nav |
| Data | IBM Plex Mono | 400, 500 | Addresses, digests, micro-labels, ledger columns |

Scale (rem at 16px; line-height; tracking):
- `--text-display` clamp(3rem, 8.4vw, 7rem); 0.94; -0.025em (Instrument Serif)
- `--text-h1` clamp(2.5rem, 5.4vw, 4.25rem); 1; -0.02em (Instrument Serif)
- `--text-h2` clamp(1.875rem, 3.4vw, 2.75rem); 1.08; -0.015em (Instrument Serif)
- `--text-h3` 1.25rem; 1.3; -0.005em (Instrument Sans 600)
- `--text-body` 1rem; 1.6 (Instrument Sans 400)
- `--text-small` 0.875rem; 1.5
- `--text-label` 0.72rem; 1.2; +0.09em uppercase (IBM Plex Mono 500)
Body measure 62ch maximum. Headlines use `text-wrap: balance`. Figures use lining proportional numerals in prose and tabular only in ledger columns (Plex Mono).

## 4. Colour (semantic tokens)
| Token | Hex | Use | Contrast |
| --- | --- | --- | --- |
| `--color-paper` | #F1EDE2 | page stock | base |
| `--color-surface` | #FAF8F1 | slips, forms, panels | base |
| `--color-well` | #E7E2D3 | inset areas | |
| `--color-rule` | #CBC4AF | hairlines, borders | decorative |
| `--color-ink` | #16140F | text, primary buttons | 15.7:1 on paper |
| `--color-ink-muted` | #5C5747 | secondary text | 6.2:1 on paper |
| `--color-on-ink-muted` | #BDB6A2 | secondary text on ink | 9.1:1 on ink |
| `--color-mark` | #F2D230 | the one accent: highlighter fill, active bar, button hover | ink on mark 12.3:1 |
| `--color-mark-deep` | #C9A800 | mark borders on paper (non-text) | |
| `--color-settled` | #1F5A3A | verified / settled, only with evidence | 7.0:1 on paper |
| `--color-error` | #B4321F | errors | 5.3:1 on paper |
| `--color-warning` | #8F5200 | caution | 5.3:1 on paper |
| `--color-recon` | #2E4A66 | reconciliation | 7.8:1 on paper |
| `--color-demo` | #5E3FBE | the synthetic demo only (isolation marker) | 6.1:1 on paper |
Legacy names (`brass*`) remain as aliases of the mark/ink system so existing components keep working; new code uses the semantic names above. Mark is never used as text colour on paper. No gradients anywhere.

## 5. Space, grid, containers
- Spacing scale (4px base): 4, 8, 12, 16, 24, 32, 48, 64, 96, 128 (`--space-1`..`--space-10`).
- Container: 1200px max, 24px gutters (16px under 640px). Reading column 62ch. Ledger/table sections may use the full container.
- Grid: 12 columns from 960px; 4 columns under 640px. Hero is asymmetric 7/5.
- Breakpoints: 640, 960, 1200.
- Sections are separated by a *double rule* (`3px double var(--color-rule)`) or white space, never by background colour slabs, except the closing ink band and footer.

## 6. Shape, borders, depth
- Radius: 2px controls and panels, 0 for slips and rules, 999px only for the status stamp.
- Form-control borders use `--color-ink-muted` (3:1 or better); decorative rules use `--color-rule` (1.5:1, never the only cue for a control).
- Borders: 1px hairline `--color-rule`; emphasis 1px `--color-ink`. Signature: dashed perforation line (`1px dashed`) on slips.
- Shadow: none, except the mobile menu sheet (`0 24px 48px -24px rgb(22 20 15 / .35)`).
- Focus: 2px solid `--color-ink`, 3px offset, plus a 6px `--color-mark` halo.

## 7. Components
- **Button primary:** ink fill, paper text, 48px, 2px radius, 600 weight; hover inverts to mark fill with ink text and an ink border; active translateY(1px). **Secondary:** transparent, 1px ink border; hover fills mark. **Text link:** underline with 2px offset; hover adds a mark highlighter behind the text.
- **Status stamp:** mono uppercase label, 1px border, 2px radius, rotated -1.5deg only for NOT SETTLED on slips (static, not animated).
- **Slip:** surface fill, 1px ink border, perforated bottom edge, mono labels over serif or sans values.
- **Header:** static, 72px. Pinned micro-row above it (Celo Mainnet, agent id, "Non-spending pilot"). Wordmark left; primary links centre-left; Sign in right. Active link: 3px mark bar beneath. Under 960px the links collapse into a Menu button that opens a full-height sheet.
- **Mobile menu:** Radix Dialog (focus trap, Escape, scroll lock, return focus). Sheet from the top, 220ms ease-out, large numbered serif links, closes on navigation, status footer.
- **Footer:** ink background; oversized edge-to-edge wordmark; three link groups; chain facts; pilot disclaimers; copyright.

## 8. Motion
- Durations 120-220ms, easing `cubic-bezier(.23,1,.32,1)`. Animate only transform and opacity.
- Allowed: button and link states, menu sheet, section rules drawing in on first view (CSS scroll-driven where supported, otherwise static), route fade (existing).
- Forbidden: parallax, floating objects, looped animation, intro sequences, animation longer than 300ms.
- `prefers-reduced-motion: reduce` removes all transitions and animations.

## 9. Accessibility
- Text contrast at least 4.5:1 (3:1 for large type and UI borders). Mark is a fill only.
- All controls 44px minimum target; visible focus everywhere; skip link retained.
- Status is never colour alone: a word and a glyph accompany every state.
- Landmarks: one `header`, one `nav` (labelled), one `main`, one `footer`. Mobile menu has an accessible name and `aria-expanded`.
- Reduced-motion and 200% zoom must not break layout; no horizontal overflow at 320px.

## 10. Banned
Soft or decorative gradients (only hard-stop marker underlines and the slip perforation are allowed), glassmorphism, glow, floating orbs, centred SaaS hero, two identical hero buttons, three-card feature grids, pill buttons, emoji, stock photography, fake testimonials or logos, purple outside the demo marker, border radius above 4px (except the stamp), decorative animation, unexplained ad-hoc colours.
