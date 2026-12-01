const rules: readonly (readonly [string, string])[] = [
  ['Exact output and all-in cap', 'Only an exact-output response whose all-in USDt debit, fee included, is within the committed cap passes review.'],
  ['Quote expiry and liquidity', 'An indicative price reserves nothing. A firm order must be fresh at execution review.'],
  ['Invoice approval and recipient consent', 'Both permissions must be verified against this exact commitment.'],
  ['Wallet, gas and allowance', 'The enrolled signer needs balances, native gas and a confirmed allowance before anything is attempted.'],
  ['Separate finalized conversion and payout', 'Each leg needs its own canonical, finalized evidence. Missing or conflicting evidence blocks settlement.'],
  ['Duplicate and unknown attempt protection', 'An unknown outcome is reconciled authoritatively. It is never retried automatically.'],
];

export default function Landing() {
  return <main id="main" className="page">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="label">Celo Mainnet · USDt → cNGN</p>
        <h1 id="hero-title" className="display">Invoice in cNGN. Fund it in <em>USDt</em>.</h1>
        <p className="lede">Set the exact amount your recipient should receive and a maximum all-in USDt debit. Daidai checks both before conversion and verifies the separate recipient payout.</p>
        <div className="hero-actions">
          <a className="btn primary" href="/invoices/new">Create an invoice</a>
          <a className="text-link" href="/pay">Review a payment link<span aria-hidden="true"> →</span></a>
        </div>
      </div>
      <aside className="slip" aria-label="Example invoice terms">
        <p className="slip-tag">Example terms · an illustration, not a live invoice</p>
        <dl className="slip-rows">
          <div><dt className="label">Exact recipient amount</dt><dd><span className="slip-figure">1,500</span> <span className="slip-unit">cNGN</span></dd></div>
          <div><dt className="label">Maximum all-in debit</dt><dd><span className="slip-figure">1.10</span> <span className="slip-unit">USDt</span></dd></div>
          <div><dt className="label">Price</dt><dd className="slip-text">Indicative until a firm order exists</dd></div>
          <div><dt className="label">Conversion</dt><dd className="slip-text">No finalized evidence</dd></div>
          <div><dt className="label">Recipient payout</dt><dd className="slip-text">No finalized evidence</dd></div>
        </dl>
        <div className="slip-foot"><span className="stamp">Not settled</span><span className="label">Committed terms never change</span></div>
      </aside>
    </section>

    <section className="rules" aria-labelledby="rules-title">
      <div className="section-head">
        <p className="label">The rulebook</p>
        <h2 id="rules-title" className="h2">Six checks stand between a quote and a payment.</h2>
      </div>
      <table className="rule-table">
        <caption className="sr-only">Daidai’s settlement review rules</caption>
        <thead><tr><th scope="col">No.</th><th scope="col">Rule</th><th scope="col">What must be true</th></tr></thead>
        <tbody>{rules.map(([name, text], i) => <tr key={name}>
          <td className="rule-no">{String(i + 1).padStart(2, '0')}</td>
          <th scope="row" className="rule-name">{name}</th>
          <td className="rule-text">{text}</td>
        </tr>)}</tbody>
      </table>
    </section>

    <section className="finality" aria-labelledby="finality-title">
      <h2 id="finality-title" className="h2">Conversion and payout are two facts, so Daidai asks for two proofs.</h2>
      <div className="finality-body">
        <p>The payer’s USDt is converted first. The recipient is paid cNGN second. Either can succeed while the other fails, so neither is allowed to stand in for the other.</p>
        <p>Until both have independent, finalized evidence the invoice reads <strong>Not settled</strong>. If an outcome is unknown, Daidai stops and reconciles instead of trying again.</p>
        <a className="text-link" href="/proof">Read the public evidence<span aria-hidden="true"> →</span></a>
      </div>
    </section>

    <section className="evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title" className="label">Verify it yourself</h2>
      <ul className="evidence-list">
        <li><a href="/agent"><span className="evidence-name">Agent #10103</span><span className="evidence-desc">The Celo ERC-8004 identity and the rules it works within.</span><span className="evidence-go" aria-hidden="true">→</span></a></li>
        <li><a href="/proof"><span className="evidence-name">Registration proof</span><span className="evidence-desc">Two providers observe the finalized mint independently.</span><span className="evidence-go" aria-hidden="true">→</span></a></li>
        <li><a href="/demo"><span className="evidence-name">Isolated demo</span><span className="evidence-desc">A synthetic workspace. Nothing in it is real.</span><span className="evidence-go" aria-hidden="true">→</span></a></li>
      </ul>
    </section>

    <section className="closer" aria-labelledby="closer-title">
      <h2 id="closer-title" className="h2">Start with the terms.</h2>
      <a className="btn primary" href="/invoices/new">Create an invoice</a>
    </section>
  </main>;
}
