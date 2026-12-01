# Mainnet pilot approval packet (not authorized, not executed)

Nothing here has been done. Approving this packet would authorize only what it states, and each financial step still needs its own explicit confirmation from the wallet holder who signs it. No funds, allowance, signature, firm quote or transaction exists today.

## 1. Participants and roles
| Role | Needed | Status |
| --- | --- | --- |
| Recipient (merchant or freelancer) | An independent, consenting person or business outside the team who accepts cNGN at a wallet they control and will sign recipient consent. | **Not recruited.** Do not present an owner-controlled account as an independent customer. |
| Payer | A wallet holding USDt that will sign invoice approval, the conversion, and the payout authorization. May be the enrolled wallet `0xe4f6b961e91b1c5c17ff34a33cbb5a998589e49e` only if the organiser confirms an enrolled sender is acceptable (an open question in `PROGRESS.md`). | **Not confirmed.** |
| Operator | Holds the Cloudflare credentials; enrolls both wallets in the pilot allowlist. Has no financial authority: Daidai holds no keys and signs nothing. | Owner. |

## 2. Invoice
- Exact recipient amount: the smallest cNGN amount Textile will quote on the corridor. **Textile's minimum size and fee schedule have not been established** (no outbound access was available when this was written). Establish it with the read-only probe `scripts/m0-qualify.mjs` and the Textile RFQ API v2 documentation before choosing the amount.
- Maximum USDt debit (fee-inclusive cap): set by the payer above the indicative all-in price shown by the product (an indicative quote of about 1.03 USDt for 1,500 cNGN was observed on 2026-11-23; that is evidence of scale, not a promise). The cap is committed in the invoice digest and cannot be raised without a new invoice.
- Expiry: short (for example 60 minutes) so a stale authorization cannot be reused.

## 3. Addresses (verified against the official event page, 2026-12-01)
- Chain: Celo mainnet, 42220.
- USDt `0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e`, 6 decimals.
- cNGN `0xf6829d7393dae24509eb1e52ee8e572e2e271a4f`, 6 decimals.
- Textile LimitOrderReactor `0xa9aa0a64769cbed4d3b1ceb4df01cde915c235b3` (the only approved spender).
- Attribution tag: `celo_597f1146c487`, required in the data of every counted transaction.
- Agent identity: ERC-8004 #10103; registry `0x8004a169fb4a3325136eb29fa0ceb6d2e539a432`.

## 4. Native gas and balances
The payer wallet needs native CELO for the conversion and for the payout transaction, USDt at least equal to the cap, and a confirmed USDt allowance to the reactor limited to the cap (the product checks balances, gas and allowance before preparing any envelope and blocks otherwise). Exact gas ceilings are the reviewed `feeLimits` in the fixture and must be re-derived from a qualified provider before the pilot.

## 5. Proposed sequence (each step a separate wallet confirmation)
1. Operator enrolls the two wallets; both sign in with their wallets.
2. Recipient creates the invoice naming the payer; both sign the exact committed digest (approval, consent).
3. Agreement is imported into the hosted journal. State: AUTHORISED.
4. Payer requests a **firm** quote (this reserves maker liquidity and needs explicit approval), the product validates it (exact output, fee-inclusive debit within cap, taker, spender, expiry), simulates the exact call, and claims it in the journal before any wallet handoff.
5. Payer sends the reviewed conversion from their wallet. Hash recorded. Two providers independently verify a canonical, finalized block.
6. Interruption demonstration (optional but strongest): stop the application here, restart, show only the payout remains and a second conversion is refused.
7. Payer approves and sends the payout to the recipient. Verified the same way. State: SETTLED, with both references shown.

## 6. Interruption, reconciliation and emergency stop
- Any ambiguous outcome (lost hash, wallet timeout, provider disagreement, delayed finality) blocks all further sending and requires evidence-based reconciliation; nothing is retried automatically.
- Stop conditions: a quote above the cap, a changed taker or recipient, a simulation that does not show the exact transfers, a provider disagreement that does not resolve, an expired authorization, any request to send something not shown in review, or a withdrawal of consent by either participant. Operator can revoke a wallet binding at any time (existing sessions of that wallet are revoked with it).

## 7. Exposure
Bounded by the committed cap in USDt plus gas for two transactions. A conversion that finalizes without a payout leaves the recipient's cNGN in the payer's wallet, which the journal then offers to forward, never to reconvert.

## 8. Disclosure consent
Before any public use of the result, both participants consent in writing to publish the transaction hashes and amounts; names and contact details stay private.

## 9. Technical prerequisites still open
- A qualified RPC provider pair with `eth_simulateV1` and finality reads (Forno previously refused simulation); provider URLs as Worker secrets.
- Textile access and a firm-quote transport, plus the handoff routes (claim, handoff, confirm, resume) exposed behind an explicit pilot gate. The hosted journal supports them; the routes are intentionally not exposed yet.
- Deployment of this branch (see `docs/DEPLOYMENT-REQUEST.md`).
