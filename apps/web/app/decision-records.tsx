import type { Decision } from '../../../src/review-decisions';

/** Rule outcomes as one ledger: rule and stamp on the first line, the reason beneath, provenance in small mono. Never colour alone. */
export function DecisionRecords({ rows }: { rows: readonly Decision[] }) {
  return <ul className="decision-ledger product-evidence">{rows.map(r => <li key={r.rule} data-outcome={r.outcome}>
    <div className="decision-head"><strong className="decision-rule">{r.rule}</strong><span className="stamp decision-stamp">{r.outcome}</span></div>
    <p>{r.reason}</p>
    <p className="decision-meta">{r.input} · {r.provenance}</p>
    <p className="decision-meta"><time dateTime={new Date(r.observedAt).toISOString()}>{new Date(r.observedAt).toISOString()}</time> · {r.correlation}</p>
  </li>)}</ul>;
}
