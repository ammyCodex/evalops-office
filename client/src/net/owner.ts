// Owner login. The owner's private key (EVALOPS_OWNER_KEY.txt, line 2) is pasted once and kept on this device.
// To prove ownership, the client signs the per-connection nonce the server sends; the server checks it with the public key.
import { OWNER_PUBLIC_JWK } from '../../../shared/owner-key';
import { ownerChallenge } from '../../../shared/protocol';

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
let key: CryptoKey | null = null;
export const isOwner = () => key !== null;

export async function ownerLogin(secret: string) {
  let k: CryptoKey;
  try { k = await crypto.subtle.importKey('jwk', JSON.parse(atob(secret.trim())), ECDSA, false, ['sign']); }
  catch { throw new Error('that does not look like the owner key'); }
  const pub = await crypto.subtle.importKey('jwk', OWNER_PUBLIC_JWK, ECDSA, false, ['verify']);
  const test = enc('login-check');
  if (!(await crypto.subtle.verify(SIGN, pub, await crypto.subtle.sign(SIGN, k, test), test))) throw new Error('this is not the owner key');
  key = k;
  try { localStorage.setItem('evalops-owner', secret.trim()); } catch { /* not persisted */ }
}
export async function signNonce(nonce: string): Promise<string | null> {
  return key ? b64(await crypto.subtle.sign(SIGN, key, enc(ownerChallenge(nonce)))) : null;
}
/** log in automatically if this device already holds the key */
export async function restoreOwner() {
  try { const s = localStorage.getItem('evalops-owner'); if (s) await ownerLogin(s); } catch { /* stale key: stay a normal player */ }
}
