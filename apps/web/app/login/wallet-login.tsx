'use client';

import { useState } from 'react';

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

/**
 * Wallet sign-in. The wallet signs a challenge composed by the server; the signature sends no transaction and approves no
 * spending. Nothing is requested beyond account access and one typed-data signature. No key ever reaches Daidai.
 */
export function WalletLogin() {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function post(body: object) {
    const res = await fetch('/api/session/wallet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    return { ok: res.ok, data: await res.json().catch(() => ({})) as Record<string, any> };
  }
  async function signIn() {
    const provider = (window as unknown as { ethereum?: Eip1193 }).ethereum;
    if (!provider) { setStatus('No wallet found. Open this page in a browser with a Celo-compatible wallet.'); return; }
    setBusy(true); setStatus('Waiting for your wallet…');
    try {
      const accounts = await provider.request({ method: 'eth_requestAccounts' }) as string[];
      const address = String(accounts?.[0] ?? '').toLowerCase();
      if (!/^0x[a-f0-9]{40}$/.test(address)) { setStatus('The wallet did not share an account.'); return; }
      const challenge = await post({ step: 'challenge', address });
      if (!challenge.ok) { setStatus('Sign-in is unavailable right now. Try again shortly.'); return; }
      setStatus('Review the message in your wallet. It sends no transaction and approves no spending.');
      const signature = await provider.request({ method: 'eth_signTypedData_v4', params: [address, JSON.stringify(challenge.data.typedData)] }) as string;
      const verified = await post({ step: 'verify', address, nonce: challenge.data.nonce, signature });
      if (!verified.ok) { setStatus('This wallet is not enrolled in the pilot, or the signature was not accepted.'); return; }
      window.location.assign('/invoices');
    } catch (error) {
      const code = (error as { code?: number })?.code;
      setStatus(code === 4001 ? 'You declined the signature request. Nothing was signed.' : 'The wallet request failed. Nothing was signed.');
    } finally { setBusy(false); }
  }
  return <section className="auth-form" aria-labelledby="wallet-signin">
    <h2 id="wallet-signin" className="heading">Sign in with your wallet</h2>
    <p className="meta">For enrolled pilot wallets. You sign one message that moves no funds.</p>
    <button type="button" className="btn primary block" onClick={signIn} disabled={busy}>Sign in with wallet</button>
    <p role="status" className="meta">{status}</p>
  </section>;
}
