'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Wordmark } from './ui';
import { allLinks, evidenceLinks, isActive, productLinks } from './nav-links';

/**
 * Header (style.md section 7): a pinned micro-row of public chain facts above a static 72 px bar.
 * Wide screens show the two link groups; under 960 px they collapse into a Menu button that opens a Radix Dialog sheet
 * (focus trap, Escape, scroll lock and focus return come from the primitive; the sheet closes on navigation).
 */
export function SiteHeader() {
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [pathname]);
  // Private routes redirect to /login without a session, so being on one means the visitor is signed in.
  const inWorkspace = /^\/(invoices|activity|merchant|pay)(\/|$)/.test(pathname);
  const link = (l: { href: string; label: string }, onClick?: () => void) =>
    <a key={l.href} href={l.href} onClick={onClick} aria-current={isActive(pathname, l.href) ? 'page' : undefined}>{l.label}</a>;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="chain-row" role="note" aria-label="Network and pilot status">
      <span>Celo Mainnet · 42220</span>
      <a href="/agent">Agent #10103</a>
      <span className="chain-pilot">Non-spending pilot</span>
    </div>
    <header className="site-header">
      <a className="site-mark" href="/" aria-label="Daidai home"><Wordmark /></a>
      <nav className="site-nav" aria-label="Main navigation">
        <div className="nav-group">{productLinks.map(l => link(l))}</div>
        <span className="nav-divider" aria-hidden="true" />
        <div className="nav-group">{evidenceLinks.map(l => link(l))}</div>
      </nav>
      {inWorkspace ? <span className="label site-signin" role="note">Signed in</span> : <a className="btn secondary compact site-signin" href="/login">Sign in</a>}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger className="menu-trigger" aria-label="Open menu">
          <span>Menu</span>
          <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false"><path d="M0 1h18M0 9h18" stroke="currentColor" strokeWidth="1.5" /></svg>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="menu-overlay" />
          <Dialog.Content className="menu-sheet" aria-describedby={undefined}>
            <div className="menu-head">
              <Dialog.Title className="menu-title">Daidai</Dialog.Title>
              <Dialog.Close className="menu-close" aria-label="Close menu"><span>Close</span>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" /></svg>
              </Dialog.Close>
            </div>
            <nav aria-label="Menu">
              <ol className="menu-list">
                {allLinks.map((l, i) => <li key={l.href}>
                  <a href={l.href} onClick={() => setOpen(false)} aria-current={isActive(pathname, l.href) ? 'page' : undefined}>
                    <span className="menu-index" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                    <span className="menu-label">{l.label}</span>
                    <span className="menu-note">{l.note}</span>
                  </a>
                </li>)}
              </ol>
            </nav>
            <div className="menu-foot">
              {inWorkspace ? null : <a className="btn primary block" href="/login" onClick={() => setOpen(false)}>Sign in</a>}
              <p className="meta">Celo Mainnet · Agent #10103 · Non-spending pilot. No funds move.</p>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </header>
  </>;
}
