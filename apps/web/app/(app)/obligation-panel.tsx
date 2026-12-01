import { productCall } from '../../lib/daidai-api';

/** Server component: the obligation as the hosted journal derives it, with the persisted decision history. Read-only. */
export async function ObligationPanel({ id, token, code, returnTo }: { id: string; token: string; code?: string; returnTo: string }) {
  const reply = await productCall({ kind: 'obligation', id, ...(code ? { code } : {}) }, token);
  const ob = reply?.kind === 'obligation' ? reply.obligation : undefined;
  return <section className="panel product-panel" aria-labelledby={'ob-' + id}>
    <h2 id={'ob-' + id}>Obligation and agent decisions</h2>
    {!ob ? <>
      <p role="status">The obligation is not in the settlement journal yet. It enters once both signatures exist.</p>
      <form action="/api/product" method="post">
        <input type="hidden" name="kind" value="obligation-import" /><input type="hidden" name="id" value={id} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <button className="btn" type="submit">Import signed agreement</button>
      </form>
    </> : <>
      <dl>
        <dt>State</dt><dd>{ob.state.replaceAll('_', ' ').toLowerCase()}</dd>
        <dt>Next permissible action</dt><dd>{ob.nextAction.replaceAll('-', ' ')}</dd>
        <dt>Why</dt><dd>{ob.reason}</dd>
        <dt>Conversion transaction</dt><dd className="mono">{ob.conversionHash ?? 'none recorded'}</dd>
        <dt>Recipient payout transaction</dt><dd className="mono">{ob.payoutHash ?? 'none recorded'}</dd>
        <dt>History integrity</dt><dd>{ob.chainOk ? 'Hash chain verifies. This proves the stored history is consistent, not who produced it.' : 'Hash chain does not verify. Treat the history as untrusted.'}</dd>
      </dl>
      {ob.state === 'SETTLED' ? <strong>Settled: conversion and payout are both finalized.</strong> : <strong>Not settled</strong>}
      <h3 className="heading">Decision history</h3>
      {ob.decisions.length === 0 ? <p>No decisions recorded.</p> : <ol className="decision-ledger">
        {[...ob.decisions].reverse().map(d => <li key={d.hash} data-outcome={d.decision}>
          <strong>{d.rule} · {d.decision}</strong>
          <p>{d.reason}</p>
          <p className="meta">Next: {d.nextAction.replaceAll('-', ' ')} · evidence: {d.evidenceSource}</p>
          <p className="meta mono" style={{ overflowWrap: 'anywhere' }}><time dateTime={new Date(d.observedAtMs).toISOString()}>{new Date(d.observedAtMs).toISOString()}</time> · {d.hash.slice(0, 16)}</p>
        </li>)}
      </ol>}
    </>}
  </section>;
}
