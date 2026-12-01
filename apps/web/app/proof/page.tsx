import { connection } from 'next/server';
import { registration } from '../../../../src/public-registration';
import { publicObservation } from '../../lib/public-observation';

import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Public verification', description: 'Independent Celo observation of Daidai’s public registration evidence.' };

export default async function Proof() {
  await connection();
  const report = await publicObservation();
  const fresh = Date.now() - report.observedAt <= 120_000;
  return <main id="main" className="page">
    <header className="page-head">
      <p className="label">Evidence</p>
      <h1 className="h1">Public verification</h1>
      <p className="lede">Registration evidence is public. Invoice, conversion and payout records are private unless separately published.</p>
    </header>

    <section className="doc-section product-evidence" aria-labelledby="reg-title">
      <h2 id="reg-title" className="doc-label">ERC-8004 registration · Agent #{registration.agent}</h2>
      <div className="doc-body">
        <p className="verdict-line">{fresh ? report.status : 'unresolved · observation stale'}</p>
        <dl className="fact-table">
          <div><dt>Network</dt><dd>Celo Mainnet · chain {registration.chain}</dd></div>
          <div><dt>Wallet</dt><dd><code>{registration.wallet}</code></dd></div>
          <div><dt>Registry</dt><dd><code>{registration.registry}</code></dd></div>
          <div><dt>Transaction</dt><dd><a href={'https://celoscan.io/tx/' + registration.hash}><code>{registration.hash}</code> ↗</a></dd></div>
          <div><dt>Observed</dt><dd><time dateTime={new Date(report.observedAt).toISOString()}>{new Date(report.observedAt).toISOString()}</time></dd></div>
        </dl>
        <h3 className="heading">Provider observations</h3>
        <ul className="provider-list">{report.providers.map(p => <li key={p.name}>
          <strong>{p.name}</strong><span>{p.kind}</span>
          {p.kind === 'finalized registration' && <p className="meta">Successful receipt · ERC-721 mint to the registered wallet · block {p.height} · finalized head {p.head}<br /><code>{p.blockHash}</code></p>}
        </li>)}</ul>
      </div>
    </section>

    <section className="doc-section" aria-labelledby="settle-title">
      <h2 id="settle-title" className="doc-label">Settlement evidence</h2>
      <div className="doc-body">
        <p className="notice"><span className="stamp">None published</span> No verified USDt conversion or cNGN payout has been published.</p>
      </div>
    </section>
  </main>;
}
