/** Single source of navigation truth for the header, the mobile menu and the footer. Real routes only. */
export type NavLink = Readonly<{ href: string; label: string; note: string }>;
export const productLinks: readonly NavLink[] = [
  { href: '/invoices', label: 'Invoices', note: 'Create, commit and share exact-amount invoices' },
  { href: '/pay', label: 'Pay', note: 'Review a committed invoice from a payment link' },
  { href: '/activity', label: 'Activity', note: 'Evidence and settlement state, per invoice' },
];
export const evidenceLinks: readonly NavLink[] = [
  { href: '/agent', label: 'Agent', note: 'Celo agent #10103 and its bounded rules' },
  { href: '/proof', label: 'Proof', note: 'Independent observation of the public registration' },
  { href: '/demo', label: 'Demo', note: 'Isolated workspace with synthetic data' },
];
export const allLinks: readonly NavLink[] = [...productLinks, ...evidenceLinks];
export function isActive(pathname: string, href: string): boolean {
  if (href === '/invoices' && (pathname === '/merchant' || pathname.startsWith('/merchant/'))) return true;
  return pathname === href || pathname.startsWith(href + '/');
}
