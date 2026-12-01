import { Wordmark } from './ui';
import { evidenceLinks, productLinks } from './nav-links';
import { registration } from '../../../src/public-registration';

export function SiteFooter() {
  return <footer className="site-footer">
    <div className="footer-inner">
      <div className="footer-lead">
        <p className="footer-claim">An invoice is a promise written down before anything moves.</p>
        <p className="footer-pilot">Non-spending pilot. No funds move, nothing is shown as settled without finalized evidence of both conversion and payout, and invitation sign-in is access control, not identity verification.</p>
      </div>
      <nav className="footer-col" aria-label="Product">
        <h2>Product</h2>
        <ul>{productLinks.map(l => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}<li><a href="/login">Sign in</a></li></ul>
      </nav>
      <nav className="footer-col" aria-label="Evidence">
        <h2>Evidence</h2>
        <ul>{evidenceLinks.map(l => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}</ul>
      </nav>
      <dl className="footer-col footer-facts">
        <dt>Network</dt><dd>Celo Mainnet · chain {registration.chain}</dd>
        <dt>Agent</dt><dd>ERC-8004 #{registration.agent}</dd>
        <dt>Mode</dt><dd>Read-only observation · dispatch disabled</dd>
      </dl>
    </div>
    <div className="footer-mark" aria-hidden="true"><Wordmark onInk /></div>
    <p className="footer-legal">© 2026 Daidai. Built for the Celo hackathon pilot.</p>
  </footer>;
}
