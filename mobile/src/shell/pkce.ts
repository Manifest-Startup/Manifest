import * as Crypto from 'expo-crypto';

/** RFC 4648 §5 base64url without padding. */
export function base64URL(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += alphabet[a >> 2];
    out += alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : alphabet[c & 63];
  }
  return out;
}

export function randomToken(byteCount: number): string {
  return base64URL(bytesToBase64(Crypto.getRandomBytes(byteCount)));
}

export interface PKCE {
  verifier: string;
  challenge: string;
  state: string;
}

/** PKCE S256 (RFC 7636): a 64-character verifier and its SHA-256 challenge. */
export async function createPKCE(): Promise<PKCE> {
  const verifier = randomToken(48);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return { verifier, challenge: base64URL(digest), state: randomToken(16) };
}
