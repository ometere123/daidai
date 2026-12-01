'use client';

import { useEffect, useState } from 'react';

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
type State = { role?: string; approval?: boolean; consent?: boolean };

/**
 * Signs the exact committed terms from the participant's own wallet (eth_signTypedData_v4). The merchant signs recipient
 * consent; the named payer signs invoice approval. No transaction, no allowance, no spending: only a signature over the digest.
 */
export function AgreementPanel({ id, as }: { id: string; as: 'merchant' | 'payer' }) {
  const [state, setState] = useState<State>({});
  const [status, setStatus] = useState('Checking agreement status…');
  const [busy, setBusy] = useState(false);
  async function post(body: object) {
    const res = await fetch('/api/agreement', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, as, ...body }), credentials: 'same-origin' });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) as Record<string, any> };
  }
  useEffect(() => {
    post({ step: 'terms' }).then(r => {
      if (!r.ok) { setStatus(r.status === 404 ? 'This wallet is not the participant named for this invoice.' : 'Agreement is not available for this invoice state.'); return; }
      setState({ role: r.data.role, approval: r.data.approval, consent: r.data.consent });
      setStatus('');
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, as]);
  const mine = state.role === 'invoice approval' ? state.approval : state.consent;
  async function sign() {
    const provider = (window as unknown as { ethereum?: Eip1193 }).ethereum;
    if (!provider) { setStatus('No wallet found in this browser.'); return; }
    setBusy(true);
    try {
      const terms = await post({ step: 'terms' });
      if (!terms.ok) { setStatus('Agreement terms are not available.'); return; }
      const accounts = await provider.request({ method: 'eth_requestAccounts' }) as string[];
      const account = String(accounts?.[0] ?? '').toLowerCase();
      setStatus('Review the terms in your wallet. This signature sends no transaction and spends nothing.');
      const signature = await provider.request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(terms.data.typedData)] }) as string;
      const done = await post({ step: 'sign', signature });
      if (!done.ok) { setStatus('The signature was not accepted. Use the wallet named for this invoice.'); return; }
      setState({ role: done.data.role, approval: done.data.approval, consent: done.data.consent });
      setStatus('Signature recorded.');
    } catch (error) {
      setStatus((error as { code?: number })?.code === 4001 ? 'You declined the signature request. Nothing was signed.' : 'The wallet request failed. Nothing was signed.');
    } finally { setBusy(false); }
  }
  const label = state.role === 'invoice approval' ? 'Sign invoice approval' : 'Sign recipient consent';
  return <div>
    <dl className="meta">
      <dt>Invoice approval (payer)</dt><dd>{state.approval ? 'Signed' : 'Not yet signed'}</dd>
      <dt>Recipient consent (merchant)</dt><dd>{state.consent ? 'Signed' : 'Not yet signed'}</dd>
    </dl>
    {state.role && !mine && <button type="button" className="btn primary" onClick={sign} disabled={busy}>{label}</button>}
    {state.role && mine && <p role="status">Your signature is recorded.</p>}
    <p role="status" className="meta">{status}</p>
  </div>;
}
