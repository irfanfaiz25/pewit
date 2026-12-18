import type { Env } from './env';
import { failure, json, readLimited } from './http';
import { BLOB_VERSION, DAY_MS, EXPIRY_DAYS, KEY_PREFIX, MAX_BLOB, MIN_BLOB } from './limits';
import { bearerToken, hashToken, isValidId, newId, newToken, tokenMatches } from './tokens';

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
}

const objectKey = (id: string) => `${KEY_PREFIX}${id}`;

export function readMeta(meta: Record<string, string> | undefined): ShareMeta | null {
  if (!meta?.t || !meta.e || !meta.c || !meta.u || !/^\d+$/.test(meta.e)) return null;
  return { t: meta.t, e: meta.e, c: meta.c, u: meta.u };
}

/** An object whose expiry has passed (or whose metadata is unreadable) counts as missing. */
export function isExpired(meta: ShareMeta | null, now: number): boolean {
  return meta === null || Number(meta.e) <= now;
}

/** Looks a share up; an expired one is removed in the background and reported as missing. */
async function find(env: Env, ctx: ExecutionContext, id: string, now: number) {
  const head = await env.SHARES.head(objectKey(id));
  if (head === null) return null;
  const meta = readMeta(head.customMetadata);
  if (isExpired(meta, now) || meta === null) {
    ctx.waitUntil(env.SHARES.delete(objectKey(id)));
    return null;
  }
  return { head, meta };
}

/** The blob a client sent, or the answer to refuse it with. */
async function readBlob(request: Request): Promise<Uint8Array | Response> {
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/octet-stream'
  ) {
    return failure('unsupported_media_type');
  }
  const blob = await readLimited(request, MAX_BLOB);
  if (blob === null) return failure('too_large');
  // Only the size and the version byte are checked: the rest is ciphertext the server cannot judge.
  if (blob.length < MIN_BLOB || blob[0] !== BLOB_VERSION) return failure('bad_request');
  return blob;
}

/** POST /api/v1/shares?expiresInDays=1|7|30 */
export async function createShare(request: Request, env: Env, now: number): Promise<Response> {
  const days = Number(new URL(request.url).searchParams.get('expiresInDays'));
  if (!(EXPIRY_DAYS as readonly number[]).includes(days)) return failure('bad_request');
  const blob = await readBlob(request);
  if (blob instanceof Response) return blob;

  const id = newId();
  const token = newToken();
  const expiresAt = now + days * DAY_MS;
  const meta: ShareMeta = {
    t: await hashToken(token),
    e: String(expiresAt),
    c: String(now),
    u: String(now),
  };
  await env.SHARES.put(objectKey(id), blob, { customMetadata: { ...meta } });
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
  const found = await find(env, ctx, id, now);
  if (found === null) return failure('not_found');
  const body = await env.SHARES.get(objectKey(id));
  // Gone between the two calls (taken back or expired by R2): the same answer as never there.
  if (body === null || body.etag !== found.head.etag) return failure('not_found');
  return new Response(body.body, {
    headers: {
      'content-type': 'application/octet-stream',
      'cache-control': 'no-store',
      'x-pewit-expires-at': found.meta.e,
    },
  });
}

/** The owner of a share, or the answer to refuse with. */
async function authorize(request: Request, meta: ShareMeta): Promise<Response | null> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) return failure('unauthorized');
  return (await tokenMatches(token, meta.t)) ? null : failure('forbidden');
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
 * end may also move later (never earlier), as in `extendShare`.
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
  const found = await find(env, ctx, id, now);
  if (found === null) return failure('not_found');
  const denied = await authorize(request, found.meta);
  if (denied !== null) return denied;
  const blob = await readBlob(request);
  if (blob instanceof Response) return blob;

  const end =
    days === null ? Number(found.meta.e) : extendedExpiry(Number(found.meta.e), days, now);
  const meta: ShareMeta = { ...found.meta, e: String(end), u: String(now) };
  // Only if nobody changed or removed it meanwhile.
  const stored = await env.SHARES.put(objectKey(id), blob, {
    customMetadata: { ...meta },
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
  const denied = await authorize(request, found.meta);
  if (denied !== null) return denied;

  const current = Number(found.meta.e);
  const end = extendedExpiry(current, days, now);
  if (end === current) return json({ expiresAt: current });

  // R2 has no way to change only the metadata of an object, so the object is written again with the same bytes.
  const body = await env.SHARES.get(objectKey(id));
  if (body === null || body.etag !== found.head.etag) return failure('not_found');
  const stored = await env.SHARES.put(objectKey(id), await body.arrayBuffer(), {
    customMetadata: { ...found.meta, e: String(end) },
    onlyIf: { etagMatches: found.head.etag },
  });
  if (stored === null) return failure('conflict');
  return json({ expiresAt: end });
}

/** DELETE /api/v1/shares/:id: idempotent, a missing or expired share is success. */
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
  const denied = await authorize(request, found.meta);
  if (denied !== null) return denied;
  await env.SHARES.delete(objectKey(id));
  return new Response(null, { status: 204 });
}
