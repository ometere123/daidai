import { connection } from 'next/server';
import { registration } from '../../../../src/public-registration';
import { publicObservation } from '../../lib/public-observation';
import { DecisionRecords } from '../decision-records';

import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Agent #10103', description: 'Daidai’s Celo ERC-8004 identity and its financial controls.' };

const limits: readonly (readonly [string, string])[] = [
  ['Exact output', 'The recipient amount is committed first. A response that delivers less, or more, is not acceptable.'],
  ['Hard USDt cap', 'The payer’s all-in debit, fee included, may not exceed the committed maximum.'],
  ['Invoice-bound consent', 'Approval and recipient consent are checked against the exact invoice commitment.'],
  ['Separate finality', 'Conversion and payout each need their own canonical, finalized evidence.'],
  ['No automatic retry', 'After an unknown outcome the agent stops. Only authoritative reconciliation can reopen an attempt.'],
];

export default async function Agent() {
  await connection();
  const report = await publicObservation();
  const corroborated = report.status === 'independently verified' && Date.now() - report.observedAt <= 120_000;
  return <main id="main" className="page">
    <header className="page-head">
      <p className="label">Celo ERC-8004 identity</p>
      <h1 className="h1">Daidai agent #10103</h1>
      <p className="lede">Daidai checks invoice terms, all-in debit and evidence for each settlement step.</p>
    </header>

    <section className="doc-section" aria-labelledby="controls-title">
      <h2 id="controls-title" className="doc-label">Financial controls</h2>
      <div className="doc-body">
        <ul className="limit-list">{limits.map(([name, text]) => <li key={name}><strong>{name}</strong><span>{text}</span></li>)}</ul>
        <p className="notice"><span className="stamp">Dispatch disabled</span> Financial execution is disabled.</p>
      </div>
    </section>

    <section className="doc-section" aria-labelledby="observed-title">
      <h2 id="observed-title" className="doc-label">Public observations</h2>
      <div className="doc-body">
        <DecisionRecords rows={[{ rule: 'Independent canonical registration', outcome: corroborated ? 'met' : 'unresolved',
          reason: 'The identity is corroborated only when both providers agree on a successful finalized mint and canonical block.',
          input: report.providers.map(p => p.name + ': ' + p.kind).join(' · '), observedAt: report.observedAt,
          provenance: 'Celo JSON-RPC', correlation: 'ERC-8004 #' + registration.agent }]} />
        <a className="text-link" href="/proof">Inspect public evidence<span aria-hidden="true"> ↗</span></a>
      </div>
    </section>
  </main>;
}
