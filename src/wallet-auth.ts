/**
 * Wallet sign-in (H1). Worker-safe: no node-only imports beyond viem.
 *
 * The Worker composes the challenge, so the browser cannot choose the audience, nonce or expiry. The wallet signs an EIP-712
 * message that moves no funds and grants no approval. Domain separation: the primary type, the domain name and the stated
 * purpose are unique to sign-in and cannot be replayed as an invoice authorization or a transaction. The proof is bound to
 * the deployment audience, expires in five minutes, and is consumed exactly once.
 */
import { recoverTypedDataAddress, type Hex } from 'viem';
import { chain } from './invoice-core.ts';

export const WALLET_CHALLENGE_TTL_MS = 5 * 60_000;
export const WALLET_PURPOSE = 'Sign in to Daidai. This signature sends no transaction and approves no spending.';
const addressPattern = /^0x[a-fA-F0-9]{40}$/;
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const signaturePattern = /^0x[a-fA-F0-9]{130}$/;

export type WalletChallenge = Readonly<{ address: string; audience: string; nonce: string; issuedAtMs: number; expiresAtMs: number }>;

export function walletSignInTypedData(c: WalletChallenge) {
  return {
    domain: { name: 'Daidai wallet sign-in', version: '1', chainId: chain },
    types: { SignIn: [
      { name: 'wallet', type: 'address' }, { name: 'audience', type: 'string' }, { name: 'nonce', type: 'string' },
      { name: 'issuedAtMs', type: 'uint256' }, { name: 'expiresAtMs', type: 'uint256' }, { name: 'purpose', type: 'string' },
    ] },
    primaryType: 'SignIn',
    message: { wallet: c.address as Hex, audience: c.audience, nonce: c.nonce, issuedAtMs: BigInt(c.issuedAtMs), expiresAtMs: BigInt(c.expiresAtMs), purpose: WALLET_PURPOSE },
  } as const;
}

/** The exact JSON a wallet receives for eth_signTypedData_v4 (EIP712Domain listed, bigints as decimal strings). */
export function walletSignInPayload(c: WalletChallenge) {
  const t = walletSignInTypedData(c);
  return JSON.parse(JSON.stringify({
    domain: t.domain, primaryType: t.primaryType,
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }], ...t.types },
    message: t.message,
  }, (_, v) => typeof v === 'bigint' ? v.toString() : v));
}

/** True only if `signature` was produced by `challenge.address` over exactly this challenge. Never throws. */
export async function verifyWalletSignIn(c: WalletChallenge, signature: string): Promise<boolean> {
  if (!signaturePattern.test(signature) || !addressPattern.test(c.address)) return false;
  try {
    const signer = await recoverTypedDataAddress({ ...walletSignInTypedData(c), signature: signature as Hex });
    return signer.toLowerCase() === c.address.toLowerCase();
  } catch { return false; }
}

function exactBody(text: string, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > 1024) return null;
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k)) ? o : null;
}
export function parseWalletChallengeBody(text: string): Readonly<{ address: string }> | null {
  const o = exactBody(text, ['address']);
  return o && typeof o.address === 'string' && addressPattern.test(o.address) && BigInt(o.address) !== 0n ? { address: o.address.toLowerCase() } : null;
}
export function parseWalletSessionBody(text: string): Readonly<{ address: string; nonce: string; signature: string }> | null {
  const o = exactBody(text, ['address', 'nonce', 'signature']);
  if (!o || typeof o.address !== 'string' || typeof o.nonce !== 'string' || typeof o.signature !== 'string') return null;
  return addressPattern.test(o.address) && noncePattern.test(o.nonce) && signaturePattern.test(o.signature)
    ? { address: o.address.toLowerCase(), nonce: o.nonce, signature: o.signature } : null;
}
