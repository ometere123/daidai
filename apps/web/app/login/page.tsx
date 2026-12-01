import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { appEnabled } from '../../lib/app-gate';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata: Metadata = { title: 'Sign in · Daidai', robots: { index: false, follow: false, nocache: true } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  if (!appEnabled()) notFound();
  const failed = (await searchParams).e === '1';
  return <main id="main" className="auth">
    <div className="auth-aside">
      <p className="label">Controlled pilot</p>
      <p className="auth-lede">Access is by single-use invitation, issued by the pilot operator.</p>
      <p className="meta">An invitation controls access. It does not verify who you are.</p>
    </div>
    <form className="auth-form" method="post" action="/api/session" autoComplete="off">
      <h1 className="h1">Sign in</h1>
      <p className="meta">Enter the invitation code you were given. Each code works once.</p>
      <div className="field">
        <label htmlFor="invitation">Invitation code</label>
        <input id="invitation" name="invitation" type="password" autoComplete="off" required minLength={32} maxLength={128}
          spellCheck={false} autoCapitalize="off" className="auth-input" aria-describedby={failed ? 'invitation-error' : undefined} />
      </div>
      {failed ? <p id="invitation-error" role="alert" data-result="invalid">That invitation is not valid.</p> : null}
      <button type="submit" className="btn primary block">Sign in</button>
    </form>
  </main>;
}
