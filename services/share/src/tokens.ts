import { fromBase64Url, toBase64Url } from '../format.mjs';
import { ID_BYTES, TOKEN_BYTES } from './limits';

const encoder = new TextEncoder();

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

/** The delete token from an `Authorization: Bearer <token>` header, or null when it is missing or malformed. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(header ?? '');
  const token = match?.[1];
  return token !== undefined && decodeExactly(token, TOKEN_BYTES) !== null ? token : null;
}

/** What the server keeps of a delete token: its SHA-256, so a leaked bucket cannot take links back. */
export async function hashToken(token: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

/** Compares a presented token with a stored hash in constant time. */
export async function tokenMatches(token: string, storedHash: string): Promise<boolean> {
  const stored = decodeExactly(storedHash, 32);
  if (stored === null) return false;
  const presented = fromBase64Url(await hashToken(token));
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
