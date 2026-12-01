import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { appEnabled } from '../../lib/app-gate';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } };

/** Authenticated read-only shell. Every page below calls requirePrivate(); this layout renders no private data. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <div className="column" data-source="authoritative" data-execution="disabled">
    <div className="topbar" role="group" aria-label="Workspace" style={{ display: 'flex' }}>
      <span>Daidai workspace</span>
      <span className="top-right">
        <span className="meta" role="note" aria-label="Data source">Authoritative · read-only</span>
        {appEnabled() && <form method="post" action="/api/session/logout">
          <button type="submit" className="btn secondary compact">Sign out</button>
        </form>}
      </span>
    </div>
    <main id="main" className="route workspace">
      {children}
    </main>
  </div>;
}
