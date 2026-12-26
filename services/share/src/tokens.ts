import { fromBase64Url, toBase64Url, tokenHash } from '../format.mjs';
import { ID_BYTES, TOKEN_BYTES } from './limits';

/** SHA-256. */
const HASH_BYTES = 32;

export function newId(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(ID_BYTES)));
}

export function newToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
}

/** The id as the strict base64url of 16 bytes. Anything else is not an id, so it never reaches the bucket. */
export function isValidId(text: string): boolean {
  return decodeExactly(text, ID_BYTES) !== null;
}

/** The delete or mark token from an `Authorization: Bearer <token>` header, or null when it is missing or malformed. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(header ?? '');
  const token = match?.[1];
  return token !== undefined && decodeExactly(token, TOKEN_BYTES) !== null ? token : null;
}

/** Whether a text is what `tokenHash` makes: the base64url of 32 bytes. */
export function isHash(text: string): boolean {
  return decodeExactly(text, HASH_BYTES) !== null;
}

/** Compares a presented token with a stored hash in constant time. */
export async function tokenMatches(token: string, storedHash: string): Promise<boolean> {
  const stored = decodeExactly(storedHash, HASH_BYTES);
  if (stored === null) return false;
  const presented = fromBase64Url(await tokenHash(token));
  return crypto.subtle.timingSafeEqual(presented, stored);
}

function decodeExactly(text: string, length: number): Uint8Array | null {
  try {
    const bytes = fromBase64Url(text);
    return bytes.length === length ? bytes : null;
  } catch {
    return null;
  }
}
