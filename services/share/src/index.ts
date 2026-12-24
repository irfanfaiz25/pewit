import { sweepExpired } from './cron';
import type { Env } from './env';
import { VIEWER_CSP, failure, json, withBaseHeaders } from './http';
import { createShare, deleteShare, extendShare, readShare, updateShare } from './shares';
import { isValidId } from './tokens';

// The Pewit share service (D-078): a small API that stores ciphertext in R2, and the page that decrypts it.
//
//   POST   /api/v1/shares?expiresInDays=1|7|30   body: the blob            -> 201 { id, deleteToken, expiresAt }
//   GET    /api/v1/shares/:id                                              -> the blob; X-Pewit-Expires-At
//   PUT    /api/v1/shares/:id[?expiresInDays=1|7|30]  Bearer <deleteToken>, body: blob  -> 200 { expiresAt }
//   PATCH  /api/v1/shares/:id?expiresInDays=1|7|30  Bearer <deleteToken>       -> 200 { expiresAt } (later, never earlier)
//   DELETE /api/v1/shares/:id            Bearer <deleteToken>              -> 204 (also when it is already gone)
//   GET    /healthz                                                        -> 200 or 503, no data (uptime checks)
//   GET    /d/:id                        the viewer page (the key is in the #fragment, which never reaches us)

const API = /^\/api\/v1\/shares(?:\/([^/]+))?$/;
const VIEWER = /^\/d\/([^/]+)$/;
/** The viewer's script, styles and icons carry a fingerprint of their content (`scripts/build-viewer.mjs`). */
const ASSET_FILE = /^\/(?:viewer\.[0-9a-f]{12}\.(?:js|css)|(?:touch-)?icon\.[0-9a-f]{12}\.png)$/;

/**
 * "Is the service up?" for an uptime check (Phase 12E). It says only `ok` or `unavailable`: nothing about any link, any
 * reader or the service's contents. It asks storage one question that has no answer to leak (does `.healthz` exist?),
 * so a broken bucket shows as 503, and it shares the per-address limit so it cannot be used to run up storage reads.
 */
async function health(env: Env, ip: string): Promise<Response> {
  if (!(await env.ACCESS_LIMITER.limit({ key: ip })).success)
    return failure('rate_limited', { 'retry-after': '60' });
  try {
    await env.SHARES.head('.healthz');
    return json({ status: 'ok' });
  } catch {
    return json({ status: 'unavailable' }, 503);
  }
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const now = Date.now();
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

  const api = API.exec(url.pathname);
  if (api !== null) {
    const id = api[1];
    const method = request.method;
    const allowed = id === undefined ? ['POST'] : ['GET', 'PUT', 'PATCH', 'DELETE'];
    if (!allowed.includes(method))
      return failure('method_not_allowed', { allow: allowed.join(', ') });
    const limiter = id === undefined ? env.CREATE_LIMITER : env.ACCESS_LIMITER;
    if (!(await limiter.limit({ key: ip })).success)
      return failure('rate_limited', { 'retry-after': '60' });
    if (id === undefined) return createShare(request, env, now);
    if (method === 'GET') return readShare(env, ctx, id, now);
    if (method === 'PUT') return updateShare(request, env, ctx, id, now);
    if (method === 'PATCH') return extendShare(request, env, ctx, id, now);
    return deleteShare(request, env, ctx, id, now);
  }

  if (request.method !== 'GET' && request.method !== 'HEAD')
    return failure('method_not_allowed', { allow: 'GET' });

  if (url.pathname === '/healthz') return health(env, ip);

  const viewer = VIEWER.exec(url.pathname);
  if (viewer !== null && isValidId(viewer[1] ?? '')) {
    const page = await env.ASSETS.fetch(
      new Request(new URL('/viewer.html', url), { method: 'GET' }),
    );
    return withBaseHeaders(page, {
      'content-security-policy': VIEWER_CSP,
      'cache-control': 'no-store, no-transform',
    });
  }
  if (ASSET_FILE.test(url.pathname)) {
    const asset = await env.ASSETS.fetch(new Request(url, { method: 'GET' }));
    // 304 answers a browser that asks "has it changed?"; anything else but the file itself is a miss.
    if (asset.status !== 200 && asset.status !== 304) return failure('not_found');
    // A name is tied to its content, so a browser may keep the file for good.
    return withBaseHeaders(asset, { 'cache-control': 'public, max-age=31536000, immutable' });
  }
  return failure('not_found');
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return withBaseHeaders(await route(request, env, ctx));
    } catch {
      // Nothing about the request goes into the answer or a log: it could hold a token.
      return withBaseHeaders(
        new Response(JSON.stringify({ error: 'internal' }), {
          status: 500,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          },
        }),
      );
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(sweepExpired(env, Date.now()).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;
