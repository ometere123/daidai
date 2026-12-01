/**
 * The authenticated wallet address, remembered next to the session so server pages can show and pre-fill it. It is not a secret
 * and it is not authority: every request is still authorized by the Worker from the session token, and the Worker, not this
 * cookie, decides who the viewer is. Same attributes as the session cookie (HttpOnly, Secure, SameSite=Strict, host-only).
 */
import { cookies } from 'next/headers';

if (typeof window !== 'undefined') throw new Error('wallet-cookie is server-only');

export const WALLET_COOKIE = '__Host-daidai_wallet';
const addressPattern = /^0x[a-f0-9]{40}$/;

export async function readWalletAddress(): Promise<string | null> {
  const value = (await cookies()).get(WALLET_COOKIE)?.value ?? '';
  return addressPattern.test(value) ? value : null;
}
export const isWalletAddress = (value: unknown): value is string => typeof value === 'string' && addressPattern.test(value);
