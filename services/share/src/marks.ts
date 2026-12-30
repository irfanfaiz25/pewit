import { toBase64Url } from '../format.mjs';
import type { Env } from './env';
import { failure, json } from './http';
import { MAX_ANSWER_BLOB, MAX_MARKS } from './limits';
import { hasRoom, listAll, marksOf } from './parts';
import { authorize, find, readBlob } from './shares';
import { isValidId } from './tokens';

// The developers' answers to a list of findings (D-157): "fixed", or taken back, and maybe a short text
// (D-179). One small encrypted blob per finding, written by whoever has the full link (the mark token is made from its
// key). The service sees which finding key was answered and when, never what the answer says.

/** The name of a finding in a link: 16 hex digits made from its id, as for a list of todos. */
const FINDING = /^[0-9a-f]{16}$/;

/** An answer as the page and Pewit get it. */
interface Mark {
  key: string;
  /** The encrypted answer, base64url. */
  answer: string;
  /** When the service stored it, by its own clock. */
  at: number;
  /** Changes with every answer; sent back in `If-Match` to replace exactly this one. */
  rev: string;
}

/** What the bucket keeps with an answer. The blob is here too, so one `list` reads all answers of a link. */
interface MarkMeta extends Record<string, string> {
  a: string;
  u: string;
}

const markKey = (id: string, finding: string) => `${marksOf(id)}${finding}`;

/** A tag for all answers together: it changes when one is added, replaced or removed. */
async function tagOf(marks: Mark[]): Promise<string> {
  const text = marks.map((mark) => `${mark.key}:${mark.rev}`).join('\n');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return `"${toBase64Url(new Uint8Array(digest))}"`;
}

/** A tag from a request. A proxy may have made it weak, which says nothing different here. */
const plainTag = (header: string | null) => header?.trim().replace(/^W\//, '') ?? null;

/** GET /api/v1/shares/:id/marks: all answers, also ones given before answers were turned off. */
export async function readMarks(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  if ((await find(env, ctx, id, now)) === null) return failure('not_found');
  const prefix = marksOf(id);
  const marks = (await listAll(env, prefix, { include: ['customMetadata'] })).flatMap(
    (object): Mark[] => {
      const { a, u } = object.customMetadata ?? {};
      if (!a || !u) return [];
      return [{ key: object.key.slice(prefix.length), answer: a, at: Number(u), rev: object.etag }];
    },
  );
  const etag = await tagOf(marks);
  if (plainTag(request.headers.get('if-none-match')) === etag)
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'no-store' } });
  return json({ marks }, 200, { etag });
}

/** Which answer a writer has seen: none yet, one revision, or a request that does not say. */
function seenBy(request: Request): { rev: string | null } | null {
  const match = plainTag(request.headers.get('if-match'));
  const none = plainTag(request.headers.get('if-none-match'));
  if (match === null) return none === '*' ? { rev: null } : null;
  const rev = /^"([0-9a-f]{32})"$/.exec(match)?.[1];
  return none === null && rev !== undefined ? { rev } : null;
}

/**
 * PUT /api/v1/shares/:id/marks/:finding. The writer says which answer it saw (`If-Match: "<rev>"`, or
 * `If-None-Match: *` for none), so two developers at once cannot overwrite each other without noticing: the later one
 * gets `409`.
 */
export async function writeMark(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  finding: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  const link = await find(env, ctx, id, now);
  if (link === null) return failure('not_found');
  // The person did not allow answers, or turned them off.
  if (link.meta.m === undefined) return failure('forbidden');
  const denied = await authorize(request, link.meta.m);
  if (denied !== null) return denied;
  const seen = seenBy(request);
  if (!FINDING.test(finding) || seen === null) return failure('bad_request');
  const blob = await readBlob(request, MAX_ANSWER_BLOB);
  if (blob instanceof Response) return blob;
  if (seen.rev === null && !(await hasRoom(env, marksOf(id), MAX_MARKS)))
    return failure('too_many');

  const meta: MarkMeta = { a: toBase64Url(blob), u: String(now) };
  // The blob is also the body: the bucket makes the revision from it, and a fresh nonce makes every blob different.
  const stored = await env.SHARES.put(markKey(id, finding), blob, {
    customMetadata: meta,
    onlyIf: seen.rev === null ? new Headers({ 'if-none-match': '*' }) : { etagMatches: seen.rev },
  });
  return stored === null ? failure('conflict') : json({ at: now, rev: stored.etag });
}

/** DELETE /api/v1/shares/:id/marks/:finding, by Pewit only: the finding left the list. Idempotent. */
export async function deleteMark(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  finding: string,
  now: number,
): Promise<Response> {
  const done = () => new Response(null, { status: 204 });
  if (!isValidId(id) || !FINDING.test(finding)) return done();
  const link = await find(env, ctx, id, now);
  if (link === null) return done();
  const denied = await authorize(request, link.meta.t);
  if (denied !== null) return denied;
  await env.SHARES.delete(markKey(id, finding));
  return done();
}
