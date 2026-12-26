// The wire format of a shared item (D-078, version 1), written against WebCrypto only so the viewer in the
// browser and the tests here use the same code. Pewit's Rust side (`domain/share_crypto.rs`) must agree with it
// byte for byte; `vectors/v1.json` is checked on both sides.
//
//   blob = 0x01 || nonce (12 bytes) || AES-256-GCM(plaintext, key, AAD "pewit-share-v1") (ciphertext || 16-byte tag)
//
// A list of findings (D-157) has more than one encrypted part under the same key. Each part is the same blob with an AAD
// of its own that says what it is, so a server that swaps two of them makes them unreadable, not wrong
// (`vectors/parts.json`).

export const VERSION = 1;
export const NONCE_LENGTH = 12;
export const KEY_LENGTH = 32;
export const TAG_LENGTH = 16;
export const AAD = new TextEncoder().encode('pewit-share-v1');
const encoder = new TextEncoder();
/** Binds a picture to its file id. */
export const fileAad = (file) => encoder.encode(`pewit-share-file-v1:${file}`);
/** Binds a developer's answer to its link and its finding. */
export const answerAad = (share, finding) =>
  encoder.encode(`pewit-share-answer-v1:${share}:${finding}`);

/** The plaintext of a share is at most 1 MiB. */
export const MAX_PLAINTEXT = 1024 * 1024;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding. */
export function toBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

/** Strict base64url without padding: anything else (padding, `+`, `/`, spaces, a bad length) throws. */
export function fromBase64Url(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) {
    throw new Error('not base64url');
  }
  const bytes = [];
  for (let i = 0; i < text.length; i += 4) {
    const chunk = text.slice(i, i + 4);
    let n = 0;
    for (const c of chunk) n = (n << 6) | B64.indexOf(c);
    n <<= 6 * (4 - chunk.length);
    bytes.push((n >> 16) & 255);
    if (chunk.length > 2) bytes.push((n >> 8) & 255);
    if (chunk.length > 3) bytes.push(n & 255);
  }
  const out = Uint8Array.from(bytes);
  // Canonical form only: the same bytes must give back the same text.
  if (toBase64Url(out) !== text) throw new Error('not canonical base64url');
  return out;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/**
 * The token that lets somebody answer: made from the key, so whoever has the full link has it, and the key cannot be
 * worked out from it.
 */
export async function markToken(keyBytes) {
  if (keyBytes.length !== KEY_LENGTH) throw new Error('bad key length');
  const prefix = encoder.encode('pewit-share-mark-v1:');
  const input = new Uint8Array(prefix.length + keyBytes.length);
  input.set(prefix);
  input.set(keyBytes, prefix.length);
  return toBase64Url(await sha256(input));
}

/** What the server keeps of a token (delete or mark): its SHA-256, so a leaked bucket cannot be used to change links. */
export async function tokenHash(token) {
  return toBase64Url(await sha256(encoder.encode(token)));
}

async function importKey(keyBytes, usage) {
  if (keyBytes.length !== KEY_LENGTH) throw new Error('bad key length');
  return crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, [usage]);
}

/** Encrypts with a given nonce (tests) or a fresh random one. */
export async function seal(
  keyBytes,
  plaintext,
  nonce = crypto.getRandomValues(new Uint8Array(NONCE_LENGTH)),
  aad = AAD,
) {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('too large');
  const key = await importKey(keyBytes, 'encrypt');
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: TAG_LENGTH * 8 },
      key,
      plaintext,
    ),
  );
  const blob = new Uint8Array(1 + NONCE_LENGTH + sealed.length);
  blob[0] = VERSION;
  blob.set(nonce, 1);
  blob.set(sealed, 1 + NONCE_LENGTH);
  return blob;
}

/** Decrypts a blob; throws on a wrong version, a short blob, a wrong key, another AAD or any change to the bytes. */
export async function open(keyBytes, blob, aad = AAD) {
  if (blob.length < 1 + NONCE_LENGTH + TAG_LENGTH) throw new Error('too short');
  if (blob[0] !== VERSION) throw new Error('unknown version');
  const key = await importKey(keyBytes, 'decrypt');
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: blob.subarray(1, 1 + NONCE_LENGTH),
      additionalData: aad,
      tagLength: TAG_LENGTH * 8,
    },
    key,
    blob.subarray(1 + NONCE_LENGTH),
  );
  return new Uint8Array(plain);
}
