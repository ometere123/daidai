import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './daidai.css';
import './product-site.css';
import './chrome.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SiteHeader } from './site-header';
import { SiteFooter } from './site-footer';

export const metadata: Metadata = {
  title: { default: 'Daidai — Exact cNGN invoices', template: '%s — Daidai' },
  description: 'Exact-amount stablecoin invoices on Celo.',
  applicationName: 'Daidai',
};
export const viewport: Viewport = { themeColor: '#F1EDE2', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en-NG"><body><SiteHeader />{children}<SiteFooter /></body></html>;
}
