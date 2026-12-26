import { tokenHash } from '../format.mjs';
import type { Env } from './env';
import { failure, json, readLimited } from './http';
import { BLOB_VERSION, DAY_MS, EXPIRY_DAYS, MAX_BLOB, MIN_BLOB } from './limits';
import { linkKey, removeLink } from './parts';
import { bearerToken, isHash, isValidId, newId, newToken, tokenMatches } from './tokens';

// The handlers of the share API (D-078). The server only ever sees a ciphertext blob, a delete token and an
// expiry; it cannot read what it stores. Nothing here logs a body, a token or an id.

/** What the bucket keeps next to the ciphertext. */
interface ShareMeta {
  /** SHA-256 of the delete token, base64url. */
  t: string;
  /** Expiry, milliseconds since the epoch. */
  e: string;
  /** Created and last updated, milliseconds since the epoch. */
  c: string;
  u: string;
  /** SHA-256 of the mark token (D-157), when readers may answer. */
  m?: string;
}

export function readMeta(meta: Record<string, string> | undefined): ShareMeta | null {
  if (!meta?.t || !meta.e || !meta.c || !meta.u || !/^\d+$/.test(meta.e)) return null;
  const known: ShareMeta = { t: meta.t, e: meta.e, c: meta.c, u: meta.u };
  if (meta.m && isHash(meta.m)) known.m = meta.m;
  return known;
}

/** An object whose expiry has passed (or whose metadata is unreadable) counts as missing. */
export function isExpired(meta: ShareMeta | null, now: number): boolean {
  return meta === null || Number(meta.e) <= now;
}

/** Looks a share up; an expired one is removed in the background, parts included, and reported as missing. */
export async function find(env: Env, ctx: ExecutionContext, id: string, now: number) {
  const head = await env.SHARES.head(linkKey(id));
  if (head === null) return null;
  const meta = readMeta(head.customMetadata);
  if (isExpired(meta, now) || meta === null) {
    ctx.waitUntil(removeLink(env, id));
    return null;
  }
  return { head, meta };
}

/** The blob a client sent, at most `max` bytes, or the answer to refuse it with. */
export async function readBlob(request: Request, max: number): Promise<Uint8Array | Response> {
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/octet-stream'
  ) {
    return failure('unsupported_media_type');
  }
  const blob = await readLimited(request, max);
  if (blob === null) return failure('too_large');
  // Only the size and the version byte are checked: the rest is ciphertext the server cannot judge.
  if (blob.length < MIN_BLOB || blob[0] !== BLOB_VERSION) return failure('bad_request');
  return blob;
}

/**
 * Whether readers may answer, from `X-Pewit-Mark-Hash`: the hash of the mark token, or `none`. `undefined` when the
 * request does not say, or the answer to refuse with.
 */
function readMarkHash(request: Request): string | null | undefined | Response {
  const given = request.headers.get('x-pewit-mark-hash');
  if (given === null) return undefined;
  if (given === 'none') return null;
  return isHash(given) ? given : failure('bad_request');
}

/** The metadata with answers on, off, or as they were. */
function withMarkHash({ m: before, ...meta }: ShareMeta, given: string | null | undefined) {
  const m = given === undefined ? before : given;
  return m ? { ...meta, m } : meta;
}

/** POST /api/v1/shares?expiresInDays=1|7|30, with `X-Pewit-Mark-Hash` when readers may answer (D-157). */
export async function createShare(request: Request, env: Env, now: number): Promise<Response> {
  const days = Number(new URL(request.url).searchParams.get('expiresInDays'));
  if (!(EXPIRY_DAYS as readonly number[]).includes(days)) return failure('bad_request');
  const markHash = readMarkHash(request);
  if (markHash instanceof Response) return markHash;
  const blob = await readBlob(request, MAX_BLOB);
  if (blob instanceof Response) return blob;

  const id = newId();
  const token = newToken();
  const expiresAt = now + days * DAY_MS;
  const meta: ShareMeta = {
    t: await tokenHash(token),
    e: String(expiresAt),
    c: String(now),
    u: String(now),
  };
  await env.SHARES.put(linkKey(id), blob, { customMetadata: withMarkHash(meta, markHash) });
  return json({ id, deleteToken: token, expiresAt }, 201);
}

/** GET /api/v1/shares/:id: the ciphertext, and when it ends in a header. */
export async function readShare(
  env: Env,
  ctx: ExecutionContext,
  id: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  // One request for the content and its end, so an update in the same moment gives the old one or the new one, whole.
  const object = await env.SHARES.get(linkKey(id));
  if (object === null) return failure('not_found');
  const meta = readMeta(object.customMetadata);
  if (meta === null || isExpired(meta, now)) {
    await object.body.cancel();
    ctx.waitUntil(removeLink(env, id));
    return failure('not_found');
  }
  return new Response(object.body, {
    headers: {
      'content-type': 'application/octet-stream',
      'cache-control': 'no-store',
      'x-pewit-expires-at': meta.e,
    },
  });
}

/** Null when the request carries the token with this hash, or the answer to refuse with. */
export async function authorize(request: Request, hash: string): Promise<Response | null> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) return failure('unauthorized');
  return (await tokenMatches(token, hash)) ? null : failure('forbidden');
}

/**
 * The optional `expiresInDays` of an update or an extension: `null` when absent, the number of days when it is one of
 * the three choices, or the answer to refuse with.
 */
function readExtension(request: Request): number | null | Response {
  const given = new URL(request.url).searchParams.getAll('expiresInDays');
  if (given.length === 0) return null;
  // Two values are ambiguous, so neither is taken.
  if (given.length > 1) return failure('bad_request');
  const days = Number(given[0]);
  return (EXPIRY_DAYS as readonly number[]).includes(days) ? days : failure('bad_request');
}

/**
 * The new end of a share: counted from now, but never earlier than the current one. A shorter choice therefore
 * changes nothing, and the end is at most 30 days from now (the longest choice).
 */
export function extendedExpiry(current: number, days: number, now: number): number {
  return Math.max(current, now + days * DAY_MS);
}

/**
 * PUT /api/v1/shares/:id[?expiresInDays=1|7|30]: replaces the ciphertext; the token stays. With `expiresInDays` the
 * end may also move later (never earlier), as in `extendShare`. `X-Pewit-Mark-Hash` turns answers on or, with `none`,
 * off; without it they stay as they are.
 */
export async function updateShare(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  const days = readExtension(request);
  if (days instanceof Response) return days;
  const markHash = readMarkHash(request);
  if (markHash instanceof Response) return markHash;
  const found = await find(env, ctx, id, now);
  if (found === null) return failure('not_found');
  const denied = await authorize(request, found.meta.t);
  if (denied !== null) return denied;
  const blob = await readBlob(request, MAX_BLOB);
  if (blob instanceof Response) return blob;

  const end =
    days === null ? Number(found.meta.e) : extendedExpiry(Number(found.meta.e), days, now);
  const meta: ShareMeta = { ...found.meta, e: String(end), u: String(now) };
  // Only if nobody changed or removed it meanwhile.
  const stored = await env.SHARES.put(linkKey(id), blob, {
    customMetadata: withMarkHash(meta, markHash),
    onlyIf: { etagMatches: found.head.etag },
  });
  if (stored === null) return failure('conflict');
  return json({ expiresAt: Number(meta.e) });
}

/**
 * PATCH /api/v1/shares/:id?expiresInDays=1|7|30: moves the end later, and nothing else. No body: the content and
 * the time of the last update stay as they are, so a person can keep a link alive without publishing edits.
 * Asking for an end that is not later than the current one succeeds and changes nothing.
 */
export async function extendShare(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  const days = readExtension(request);
  if (days === null) return failure('bad_request');
  if (days instanceof Response) return days;
  const found = await find(env, ctx, id, now);
  if (found === null) return failure('not_found');
  const denied = await authorize(request, found.meta.t);
  if (denied !== null) return denied;

  const current = Number(found.meta.e);
  const end = extendedExpiry(current, days, now);
  if (end === current) return json({ expiresAt: current });

  // R2 has no way to change only the metadata of an object, so the object is written again with the same bytes.
  const body = await env.SHARES.get(linkKey(id));
  if (body === null) return failure('not_found');
  if (body.etag !== found.head.etag) {
    await body.body.cancel();
    return failure('conflict');
  }
  const stored = await env.SHARES.put(linkKey(id), await body.arrayBuffer(), {
    customMetadata: { ...found.meta, e: String(end) },
    onlyIf: { etagMatches: found.head.etag },
  });
  if (stored === null) return failure('conflict');
  return json({ expiresAt: end });
}

/** DELETE /api/v1/shares/:id: the link, its pictures and its answers. Idempotent, a missing or expired share is success. */
export async function deleteShare(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return new Response(null, { status: 204 });
  const found = await find(env, ctx, id, now);
  if (found === null) return new Response(null, { status: 204 });
  const denied = await authorize(request, found.meta.t);
  if (denied !== null) return denied;
  await removeLink(env, id);
  return new Response(null, { status: 204 });
}
