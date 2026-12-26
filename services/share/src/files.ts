import type { Env } from './env';
import { failure } from './http';
import { MAX_BLOB, MAX_FILES } from './limits';
import { filesOf, hasRoom } from './parts';
import { authorize, find, readBlob } from './shares';
import { isValidId } from './tokens';

// The pictures of a list of findings (D-157): one encrypted blob each, under an id Pewit chooses and names inside the
// encrypted list. The service cannot tell which ids a list names.

const fileKey = (id: string, file: string) => `${filesOf(id)}${file}`;
const gone = () => new Response(null, { status: 204 });

/** GET /api/v1/shares/:id/files/:file */
export async function readFile(
  env: Env,
  ctx: ExecutionContext,
  id: string,
  file: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id) || !isValidId(file)) return failure('not_found');
  if ((await find(env, ctx, id, now)) === null) return failure('not_found');
  const object = await env.SHARES.get(fileKey(id, file));
  if (object === null) return failure('not_found');
  return new Response(object.body, {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
  });
}

/**
 * PUT /api/v1/shares/:id/files/:file. Sending the same id again replaces the blob: a retry after a lost answer succeeds,
 * and Pewit can write a picture again before the bucket's own 31-day rule removes it.
 */
export async function writeFile(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  file: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id)) return failure('not_found');
  const link = await find(env, ctx, id, now);
  if (link === null) return failure('not_found');
  const denied = await authorize(request, link.meta.t);
  if (denied !== null) return denied;
  if (!isValidId(file)) return failure('bad_request');
  const blob = await readBlob(request, MAX_BLOB);
  if (blob instanceof Response) return blob;
  const key = fileKey(id, file);
  if (!(await hasRoom(env, filesOf(id), MAX_FILES)) && (await env.SHARES.head(key)) === null)
    return failure('too_many');
  await env.SHARES.put(key, blob);
  return gone();
}

/** DELETE /api/v1/shares/:id/files/:file: idempotent, like removing a link. */
export async function deleteFile(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  file: string,
  now: number,
): Promise<Response> {
  if (!isValidId(id) || !isValidId(file)) return gone();
  const link = await find(env, ctx, id, now);
  if (link === null) return gone();
  const denied = await authorize(request, link.meta.t);
  if (denied !== null) return denied;
  await env.SHARES.delete(fileKey(id, file));
  return gone();
}
