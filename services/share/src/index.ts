import { sweepExpired } from './cron';
import type { Env } from './env';
import { deleteFile, readFile, writeFile } from './files';
import { VIEWER_CSP, failure, json, withBaseHeaders } from './http';
import { deleteMark, readMarks, writeMark } from './marks';
import { createShare, deleteShare, extendShare, readShare, updateShare } from './shares';
import { isValidId } from './tokens';

// The Pewit share service (D-078): a small API that stores ciphertext in R2, and the page that decrypts it.
//
//   POST   /api/v1/shares?expiresInDays=1|7|30   body: the blob            -> 201 { id, deleteToken, expiresAt }
//   GET    /api/v1/shares/:id                                              -> the blob; X-Pewit-Expires-At
//   PUT    /api/v1/shares/:id[?expiresInDays=1|7|30]  Bearer <deleteToken>, body: blob  -> 200 { expiresAt }
//   PATCH  /api/v1/shares/:id?expiresInDays=1|7|30  Bearer <deleteToken>       -> 200 { expiresAt } (later, never earlier)
//   DELETE /api/v1/shares/:id            Bearer <deleteToken>              -> 204 (also when it is already gone)
//   GET    /api/v1/shares/:id/files/:file      a picture (D-157)            -> the blob
//   PUT    /api/v1/shares/:id/files/:file      Bearer <deleteToken>, body   -> 204
//   DELETE /api/v1/shares/:id/files/:file      Bearer <deleteToken>         -> 204 (also when it is already gone)
//   GET    /api/v1/shares/:id/marks            the developers' answers      -> 200 { marks }, or 304
//   PUT    /api/v1/shares/:id/marks/:finding   Bearer <markToken>, body     -> 200 { at, rev }, or 409
//   DELETE /api/v1/shares/:id/marks/:finding   Bearer <deleteToken>         -> 204 (also when it is already gone)
//   GET    /healthz                                                        -> 200 or 503, no data (uptime checks)
//   GET    /d/:id                        the viewer page (the key is in the #fragment, which never reaches us)

const API = /^\/api\/v1\/shares(?:\/([^/]+)(?:\/(files|marks)(?:\/([^/]+))?)?)?$/;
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

type Handler = (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  now: number,
) => Promise<Response>;

/** What a path of the API takes: its methods, and the limit they share. */
interface Endpoint {
  limiter: RateLimit;
  methods: Partial<Record<string, Handler>>;
}

/** The endpoint of a path that `API` matched, or null when there is none (`/files` without a file). */
function endpointFor(env: Env, [, id, part, name]: RegExpExecArray): Endpoint | null {
  if (id === undefined)
    return {
      limiter: env.CREATE_LIMITER,
      methods: { POST: (request, env, _ctx, now) => createShare(request, env, now) },
    };
  if (part === undefined)
    return {
      limiter: env.ACCESS_LIMITER,
      methods: {
        GET: (_request, env, ctx, now) => readShare(env, ctx, id, now),
        PUT: (request, env, ctx, now) => updateShare(request, env, ctx, id, now),
        PATCH: (request, env, ctx, now) => extendShare(request, env, ctx, id, now),
        DELETE: (request, env, ctx, now) => deleteShare(request, env, ctx, id, now),
      },
    };
  if (part === 'files')
    return name === undefined
      ? null
      : {
          limiter: env.FILES_LIMITER,
          methods: {
            GET: (_request, env, ctx, now) => readFile(env, ctx, id, name, now),
            PUT: (request, env, ctx, now) => writeFile(request, env, ctx, id, name, now),
            DELETE: (request, env, ctx, now) => deleteFile(request, env, ctx, id, name, now),
          },
        };
  return name === undefined
    ? {
        limiter: env.ACCESS_LIMITER,
        methods: { GET: (request, env, ctx, now) => readMarks(request, env, ctx, id, now) },
      }
    : {
        limiter: env.ACCESS_LIMITER,
        methods: {
          PUT: (request, env, ctx, now) => writeMark(request, env, ctx, id, name, now),
          DELETE: (request, env, ctx, now) => deleteMark(request, env, ctx, id, name, now),
        },
      };
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const now = Date.now();
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

  const api = API.exec(url.pathname);
  if (api !== null) {
    const endpoint = endpointFor(env, api);
    if (endpoint === null) return failure('not_found');
    // `hasOwn`: a method is any word a client sends, `toString` too.
    const handle = Object.hasOwn(endpoint.methods, request.method)
      ? endpoint.methods[request.method]
      : undefined;
    if (handle === undefined)
      return failure('method_not_allowed', { allow: Object.keys(endpoint.methods).join(', ') });
    if (!(await endpoint.limiter.limit({ key: ip })).success)
      return failure('rate_limited', { 'retry-after': '60' });
    return handle(request, env, ctx, now);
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
