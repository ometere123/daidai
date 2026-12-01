# Submission requirements and evidence

Source: the official event page, https://www.loops.house/agents-open-for-business, read on 2026-12-01. Submissions close Monday 7 December 2026 at 09:00 GMT. Winners are announced Friday 11 December. Track entered: **Stablecoin Corridors (Textile FX)**.

Status vocabulary: **Done** (verified, evidence named), **Partly** (built, not proven live), **Not met** (an owner-approved financial action is still required), **Unverified** (cannot be checked from here).

| Requirement (official wording, abridged) | Status | Evidence or what is missing |
| --- | --- | --- |
| Celo mainnet only | Done by design | Every corridor constant is chain 42220 (`src/invoice-core.ts`). No other chain is accepted by the invoice commitment. |
| Register the agent on ERC-8004 | Done | Agent #10103 on Celo mainnet, wallet `0xe4f6b961e91b1c5c17ff34a33cbb5a998589e49e`, registration transaction `0xdefee0ab7ede1b8d787b195218cc922681364af1f42264f4332fd3309672161b`. The public `/proof` page checks it live against two providers; provider answers vary over time: two checks minutes apart on 2026-12-01 showed both providers agreeing on the finalized mint, then Forno returning a missing receipt (the page then correctly shows "unresolved"). The recorded evidence from P08B23 is the stable record. |
| Public GitHub repo at registration that still resolves at judging | Done | https://github.com/ometere123/daidai is public. Its history was rewritten on or before 27 Nov; the earliest commit is dated 22 Nov. |
| Code written during the hackathon, from 20 Nov | Done | Earliest commit 2026-11-22. |
| An attribution tag in every transaction to be counted | Partly | The tag `celo_597f1146c487` is applied and verified by the transaction envelope code (`tag`, `verifyTag`) and required by the transaction verifier. No mainnet transaction has been sent, so no tagged activity exists yet. |
| Track: at least one tagged Textile FX conversion on Celo mainnet in a listed corridor, used in the product flow | **Not met** | No conversion has been executed. Requires the owner-approved pilot in `docs/PILOT-APPROVAL-PACKET.md`. |
| Track: payments in a local stablecoin reach a recipient outside the team | **Not met** | No payout has been made. Needs a consenting independent recipient (see the pilot packet) and the same approval. |
| Track: arbitrage, self-trading and acting as a Textile maker do not count | Compliant by design | The corridor is a single payer-to-recipient obligation; the agent never trades for itself and is never a maker. Owner-controlled test accounts must not be presented as independent customers. |
| Judging: quality of execution | Partly | Committed invoices, wallet-bound identities, in-product signatures, an atomic hosted journal, restart recovery and a hash-chained decision history exist and are tested (see README and `whereistopped.md` for exact counts). Not deployed to the hosted environment in this branch. |
| Judging: clear value proposition | Done | README. |
| Judging: initial traction with tagged onchain activity | **Not met** | None exists. Nothing is claimed. |
| Judging: a named user with a real job done | **Not met** | No pilot participant has been recruited or recorded. Nothing is claimed. |
| Follow @Celo and @CeloDevs on X | Unverified | Owner action. |
| Self Agent ID (recommended, not required) | Not done | Optional. |

## What would turn the "Not met" rows into "Done"
One approved pilot invoice settled end to end on mainnet: a real recipient outside the team who accepts cNGN, a payer holding USDt, one Textile conversion tagged with the attribution code, one recipient payout, both finalized and independently verified, with both participants' consent to publish. Until then the honest submission statement is: the control plane and hosted architecture are built and tested; no live settlement has been performed.
