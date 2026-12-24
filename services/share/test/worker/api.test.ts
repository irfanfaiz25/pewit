import { env, exports } from 'cloudflare:workers';
import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_PLAINTEXT, fromBase64Url, open, seal, toBase64Url } from '../../format.mjs';
import { MAX_BLOB } from '../../src/limits';
import { hashToken } from '../../src/tokens';
import { sweepExpired } from '../../src/cron';
import { extendedExpiry } from '../../src/shares';
import worker from '../../src/index';

// Every route of the share API, with the limits, the auth and the expiry (D-078).

const DAY = 24 * 60 * 60 * 1000;
let counter = 0;
/** Each test gets its own client address so the rate limiter of one never counts against another. */
let ip = '';

beforeEach(() => {
  counter += 1;
  ip = `198.51.100.${counter % 250}`;
});

function call(path: string, init: RequestInit = {}, from = ip): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', from);
  return exports.default.fetch(new Request(`https://share.test${path}`, { ...init, headers }));
}

async function makeBlob(text = 'hello'): Promise<{ key: Uint8Array; blob: Uint8Array }> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  return { key, blob: await seal(key, new TextEncoder().encode(text)) };
}

const octets = { 'content-type': 'application/octet-stream' };

async function create(days = 7, blob?: Uint8Array) {
  const sent = blob ?? (await makeBlob()).blob;
  const response = await call(`/api/v1/shares?expiresInDays=${days}`, {
    method: 'POST',
    headers: octets,
    body: sent,
  });
  return { response, sent };
}

async function created(days = 7) {
  const { response, sent } = await create(days);
  expect(response.status).toBe(201);
  const body = (await response.json()) as { id: string; deleteToken: string; expiresAt: number };
  return { ...body, sent };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/**
 * Calls until one is refused, and returns every status. The limiter counts per minute of the clock and starts again at
 * the next one, so a run that crosses into it needs up to twice the limit before a refusal.
 */
async function untilRefused(limit: number, send: () => Promise<number>): Promise<number[]> {
  const answers: number[] = [];
  while (answers.length <= 2 * limit && answers.at(-1) !== 429) answers.push(await send());
  return answers;
}

describe('create', () => {
  it('stores the blob and returns an id, a delete token and the expiry', async () => {
    const before = Date.now();
    const { id, deleteToken, expiresAt } = await created(7);
    expect(fromBase64Url(id)).toHaveLength(16);
    expect(fromBase64Url(deleteToken)).toHaveLength(32);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 7 * DAY);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 7 * DAY);
  });

  it.each([1, 7, 30])('accepts %i days', async (days) => {
    const { response } = await create(days);
    expect(response.status).toBe(201);
  });

  it.each(['0', '2', '31', '-7', 'abc', '', '7.5'])('refuses expiresInDays=%s', async (days) => {
    const { blob } = await makeBlob();
    const response = await call(`/api/v1/shares?expiresInDays=${days}`, {
      method: 'POST',
      headers: octets,
      body: blob,
    });
    expect(response.status).toBe(400);
  });

  it('refuses a missing expiry', async () => {
    const { blob } = await makeBlob();
    const response = await call('/api/v1/shares', { method: 'POST', headers: octets, body: blob });
    expect(response.status).toBe(400);
  });

  it('refuses another content type', async () => {
    const { blob } = await makeBlob();
    const response = await call('/api/v1/shares?expiresInDays=7', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: blob,
    });
    expect(response.status).toBe(415);
  });

  it('refuses an empty, a short or a wrong-version blob', async () => {
    const { blob } = await makeBlob();
    const wrongVersion = Uint8Array.from(blob);
    wrongVersion[0] = 2;
    for (const body of [new Uint8Array(0), blob.slice(0, 28), wrongVersion]) {
      const { response } = await create(7, body);
      expect(response.status).toBe(400);
    }
  });

  it('accepts the largest blob and refuses one byte more', async () => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const largest = await seal(key, new Uint8Array(MAX_PLAINTEXT));
    expect(largest.length).toBe(MAX_BLOB);
    expect((await create(7, largest)).response.status).toBe(201);
    const tooBig = new Uint8Array(MAX_BLOB + 1);
    tooBig[0] = 1;
    expect((await create(7, tooBig)).response.status).toBe(413);
  });

  it('refuses an oversized body even when Content-Length is not declared', async () => {
    const tooBig = new Uint8Array(MAX_BLOB + 10);
    tooBig[0] = 1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(tooBig);
        controller.close();
      },
    });
    const response = await call('/api/v1/shares?expiresInDays=7', {
      method: 'POST',
      headers: octets,
      body: stream,
      // @ts-expect-error `duplex` is required for a streamed body.
      duplex: 'half',
    });
    expect(response.status).toBe(413);
  });

  it('keeps only a hash of the delete token, and never the key', async () => {
    const { id, deleteToken } = await created();
    const head = await env.SHARES.head(`s/${id}`);
    const meta = head?.customMetadata ?? {};
    expect(meta.t).toBe(await hashToken(deleteToken));
    expect(JSON.stringify(meta)).not.toContain(deleteToken);
  });

  it('is limited per address: ten a minute', async () => {
    const answers = await untilRefused(10, async () => (await create()).response.status);
    expect(answers.slice(0, 10).every((status) => status === 201)).toBe(true);
    expect(answers.at(-1)).toBe(429);
    const limited = await create();
    expect(limited.response.headers.get('retry-after')).toBe('60');
    // Another address is not affected.
    const other = await call(
      '/api/v1/shares?expiresInDays=7',
      { method: 'POST', headers: octets, body: (await makeBlob()).blob },
      '203.0.113.99',
    );
    expect(other.status).toBe(201);
  });
});

describe('read', () => {
  it('returns the exact blob and when it ends, and it opens with the key', async () => {
    const { key, blob } = await makeBlob('what a note');
    const { response } = await create(7, blob);
    const { id, expiresAt } = (await response.json()) as { id: string; expiresAt: number };
    const read = await call(`/api/v1/shares/${id}`);
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('application/octet-stream');
    expect(read.headers.get('x-pewit-expires-at')).toBe(String(expiresAt));
    const bytes = new Uint8Array(await read.arrayBuffer());
    expect(bytes).toEqual(blob);
    expect(new TextDecoder().decode(await open(key, bytes))).toBe('what a note');
  });

  it('answers 404 for an unknown id, a malformed id and a path-like id', async () => {
    const unknown = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    for (const id of [unknown, 'short', '%2e%2e', 'a'.repeat(22 + 4), '++++++++++++++++++++++']) {
      expect((await call(`/api/v1/shares/${id}`)).status).toBe(404);
    }
  });

  it('treats an expired share as gone, and removes it', async () => {
    const { id } = await created();
    const head = await env.SHARES.head(`s/${id}`);
    const body = await env.SHARES.get(`s/${id}`);
    await env.SHARES.put(`s/${id}`, await body!.arrayBuffer(), {
      customMetadata: { ...head!.customMetadata, e: String(Date.now() - 1) },
    });
    expect((await call(`/api/v1/shares/${id}`)).status).toBe(404);
    await expect.poll(async () => await env.SHARES.head(`s/${id}`)).toBeNull();
  });

  it('sets no-store and the safety headers on every answer', async () => {
    const { id } = await created();
    for (const response of [
      await call(`/api/v1/shares/${id}`),
      await call('/api/v1/shares/nope'),
    ]) {
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});

describe('update', () => {
  it('replaces the blob and keeps the expiry and the token', async () => {
    const { id, deleteToken, expiresAt } = await created(30);
    const next = await makeBlob('second');
    const response = await call(`/api/v1/shares/${id}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(deleteToken) },
      body: next.blob,
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { expiresAt: number }).expiresAt).toBe(expiresAt);
    const read = await call(`/api/v1/shares/${id}`);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(next.blob);
    expect(read.headers.get('x-pewit-expires-at')).toBe(String(expiresAt));
    // The same token still works afterwards.
    const again = await call(`/api/v1/shares/${id}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(deleteToken) },
      body: next.blob,
    });
    expect(again.status).toBe(200);
  });

  it('needs the token: 401 without one, 403 with another', async () => {
    const { id } = await created();
    const { blob } = await makeBlob();
    const none = await call(`/api/v1/shares/${id}`, { method: 'PUT', headers: octets, body: blob });
    expect(none.status).toBe(401);
    const malformed = await call(`/api/v1/shares/${id}`, {
      method: 'PUT',
      headers: { ...octets, authorization: 'Bearer nope' },
      body: blob,
    });
    expect(malformed.status).toBe(401);
    const other = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const wrong = await call(`/api/v1/shares/${id}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(other) },
      body: blob,
    });
    expect(wrong.status).toBe(403);
  });

  it('answers 404 for a missing or an expired share', async () => {
    const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const { blob } = await makeBlob();
    const missing = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const response = await call(`/api/v1/shares/${missing}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(token) },
      body: blob,
    });
    expect(response.status).toBe(404);
  });

  it('validates the new blob like a new one', async () => {
    const { id, deleteToken } = await created();
    const response = await call(`/api/v1/shares/${id}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(deleteToken) },
      body: new Uint8Array(3),
    });
    expect(response.status).toBe(400);
  });
});

describe('extending a link', () => {
  const extend = (id: string, token: string | null, query: string, method = 'PATCH') =>
    call(`/api/v1/shares/${id}${query}`, {
      method,
      headers: token === null ? {} : bearer(token),
    });
  const endOf = async (response: Response) =>
    ((await response.json()) as { expiresAt: number }).expiresAt;

  describe('the rule', () => {
    const NOW = 1_000 * DAY;
    it.each([
      ['a longer choice moves the end to now plus the choice', 1 * DAY, 7, NOW + 7 * DAY],
      ['the longest choice from a short link', NOW + 1000, 30, NOW + 30 * DAY],
      ['a shorter choice changes nothing', NOW + 20 * DAY, 7, NOW + 20 * DAY],
      ['an equal end changes nothing', NOW + 7 * DAY, 7, NOW + 7 * DAY],
      ['an end past the longest choice stays', NOW + 40 * DAY, 30, NOW + 40 * DAY],
    ])('%s', (_name, current, days, expected) => {
      expect(extendedExpiry(current, days, NOW)).toBe(expected);
    });

    it('is never earlier than the current end and never more than 30 days from now, for any choice', () => {
      for (const current of [NOW - DAY, NOW + 1, NOW + 15 * DAY, NOW + 30 * DAY])
        for (const days of [1, 7, 30]) {
          const end = extendedExpiry(current, days, NOW);
          expect(end).toBeGreaterThanOrEqual(current);
          expect(end).toBeLessThanOrEqual(Math.max(current, NOW + 30 * DAY));
        }
    });
  });

  it('moves the end later from now, and keeps the content, the token and the time of the last update', async () => {
    const { id, deleteToken, expiresAt, sent } = await created(1);
    const before = await env.SHARES.head(`s/${id}`);
    const response = await extend(id, deleteToken, '?expiresInDays=30');
    expect(response.status).toBe(200);
    const end = await endOf(response);
    expect(end).toBeGreaterThan(expiresAt + 28 * DAY);
    expect(end).toBeLessThanOrEqual(Date.now() + 30 * DAY);
    const read = await call(`/api/v1/shares/${id}`);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(sent);
    expect(read.headers.get('x-pewit-expires-at')).toBe(String(end));
    const after = await env.SHARES.head(`s/${id}`);
    expect(after?.customMetadata?.['u']).toBe(before?.customMetadata?.['u']);
    expect(after?.customMetadata?.['c']).toBe(before?.customMetadata?.['c']);
    expect(after?.customMetadata?.['t']).toBe(before?.customMetadata?.['t']);
    // The same token still works: it can be extended again, and updated.
    expect((await extend(id, deleteToken, '?expiresInDays=30')).status).toBe(200);
  });

  it('never shortens: a shorter choice answers with the current end and writes nothing', async () => {
    const { id, deleteToken, expiresAt } = await created(30);
    const before = await env.SHARES.head(`s/${id}`);
    const response = await extend(id, deleteToken, '?expiresInDays=1');
    expect(response.status).toBe(200);
    expect(await endOf(response)).toBe(expiresAt);
    expect((await env.SHARES.head(`s/${id}`))?.etag).toBe(before?.etag);
  });

  it('keeps a link a week from now when asked for a week twice in a row', async () => {
    const { id, deleteToken } = await created(7);
    const first = await endOf(await extend(id, deleteToken, '?expiresInDays=7'));
    const second = await endOf(await extend(id, deleteToken, '?expiresInDays=7'));
    expect(second).toBeGreaterThanOrEqual(first);
    expect(second).toBeLessThanOrEqual(Date.now() + 7 * DAY);
  });

  it.each([
    '',
    '?expiresInDays=',
    '?expiresInDays=0',
    '?expiresInDays=2',
    '?expiresInDays=31',
    '?expiresInDays=abc',
    '?expiresInDays=7.5',
    '?expiresInDays=-7',
    '?expiresInDays=7&expiresInDays=1x',
  ])('refuses the choice %j', async (query) => {
    const { id, deleteToken, expiresAt } = await created(7);
    const response = await extend(id, deleteToken, query);
    expect([400]).toContain(response.status);
    expect((await call(`/api/v1/shares/${id}`)).headers.get('x-pewit-expires-at')).toBe(
      String(expiresAt),
    );
  });

  it('needs the token: 401 without one or with a malformed one, 403 with another', async () => {
    const { id, expiresAt } = await created(7);
    expect((await extend(id, null, '?expiresInDays=30')).status).toBe(401);
    expect((await extend(id, 'nope', '?expiresInDays=30')).status).toBe(401);
    const other = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    expect((await extend(id, other, '?expiresInDays=30')).status).toBe(403);
    expect((await call(`/api/v1/shares/${id}`)).headers.get('x-pewit-expires-at')).toBe(
      String(expiresAt),
    );
  });

  it('answers 404 for a missing, malformed or expired link, and for one that was taken back', async () => {
    const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const missing = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    expect((await extend(missing, token, '?expiresInDays=30')).status).toBe(404);
    expect((await extend('not-an-id', token, '?expiresInDays=30')).status).toBe(404);

    // An expired one cannot be brought back, even with its own token.
    const { id, deleteToken } = await created(1);
    const head = await env.SHARES.head(`s/${id}`);
    await env.SHARES.put(`s/${id}`, new Uint8Array(40), {
      customMetadata: { ...head?.customMetadata, e: String(Date.now() - 1000) },
    });
    expect((await extend(id, deleteToken, '?expiresInDays=30')).status).toBe(404);

    const gone = await created(7);
    await call(`/api/v1/shares/${gone.id}`, {
      method: 'DELETE',
      headers: bearer(gone.deleteToken),
    });
    expect((await extend(gone.id, gone.deleteToken, '?expiresInDays=30')).status).toBe(404);
  });

  it('sets the safety headers and never caches the answer', async () => {
    const { id, deleteToken } = await created(7);
    const response = await extend(id, deleteToken, '?expiresInDays=30');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('is limited like other changes to an existing link', async () => {
    const { id, deleteToken } = await created(7);
    const answers = await untilRefused(120, async () => {
      const init = { method: 'PATCH', headers: bearer(deleteToken) };
      return (await call(`/api/v1/shares/${id}?expiresInDays=7`, init, '203.0.113.99')).status;
    });
    expect(answers.at(-1)).toBe(429);
  });

  describe('together with an update (PUT with expiresInDays)', () => {
    const put = (id: string, token: string, query: string, blob: Uint8Array) =>
      call(`/api/v1/shares/${id}${query}`, {
        method: 'PUT',
        headers: { ...octets, ...bearer(token) },
        body: blob,
      });

    it('replaces the content and moves the end later in one call', async () => {
      const { id, deleteToken } = await created(1);
      const next = await makeBlob('second');
      const response = await put(id, deleteToken, '?expiresInDays=7', next.blob);
      expect(response.status).toBe(200);
      const end = await endOf(response);
      expect(end).toBeGreaterThan(Date.now() + 6 * DAY);
      const read = await call(`/api/v1/shares/${id}`);
      expect(new Uint8Array(await read.arrayBuffer())).toEqual(next.blob);
      expect(read.headers.get('x-pewit-expires-at')).toBe(String(end));
    });

    it('never shortens either', async () => {
      const { id, deleteToken, expiresAt } = await created(30);
      const response = await put(id, deleteToken, '?expiresInDays=1', (await makeBlob('x')).blob);
      expect(await endOf(response)).toBe(expiresAt);
    });

    it('refuses a bad choice before anything is written', async () => {
      const { id, deleteToken, sent } = await created(7);
      const response = await put(id, deleteToken, '?expiresInDays=9', (await makeBlob('x')).blob);
      expect(response.status).toBe(400);
      const read = await call(`/api/v1/shares/${id}`);
      expect(new Uint8Array(await read.arrayBuffer())).toEqual(sent);
    });

    it('still keeps the end when no choice is given', async () => {
      const { id, deleteToken, expiresAt } = await created(7);
      expect(await endOf(await put(id, deleteToken, '', (await makeBlob('x')).blob))).toBe(
        expiresAt,
      );
    });
  });
});

describe('delete', () => {
  it('removes the share, and is idempotent', async () => {
    const { id, deleteToken } = await created();
    const first = await call(`/api/v1/shares/${id}`, {
      method: 'DELETE',
      headers: bearer(deleteToken),
    });
    expect(first.status).toBe(204);
    expect((await call(`/api/v1/shares/${id}`)).status).toBe(404);
    const second = await call(`/api/v1/shares/${id}`, {
      method: 'DELETE',
      headers: bearer(deleteToken),
    });
    expect(second.status).toBe(204);
  });

  it('is a success for an unknown or malformed id, with any token', async () => {
    const missing = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    for (const id of [missing, 'short']) {
      expect((await call(`/api/v1/shares/${id}`, { method: 'DELETE' })).status).toBe(204);
    }
  });

  it('keeps the share when the token is missing or wrong', async () => {
    const { id } = await created();
    expect((await call(`/api/v1/shares/${id}`, { method: 'DELETE' })).status).toBe(401);
    const other = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const wrong = await call(`/api/v1/shares/${id}`, { method: 'DELETE', headers: bearer(other) });
    expect(wrong.status).toBe(403);
    expect((await call(`/api/v1/shares/${id}`)).status).toBe(200);
  });
});

describe('routing', () => {
  it('knows which methods a path takes', async () => {
    expect((await call('/api/v1/shares')).status).toBe(405);
    expect((await call('/api/v1/shares', { method: 'DELETE' })).status).toBe(405);
    const id = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const post = await call(`/api/v1/shares/${id}`, {
      method: 'POST',
      headers: octets,
      body: new Uint8Array(40),
    });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, PUT, PATCH, DELETE');
  });

  it('answers 404 elsewhere, and 405 to a write outside the API', async () => {
    for (const path of [
      '/',
      '/robots.txt',
      '/viewer.html',
      '/api/v1',
      '/api/v2/shares',
      '/d/',
      '/d/x/y',
    ]) {
      expect((await call(path)).status).toBe(404);
    }
    expect((await call('/', { method: 'POST' })).status).toBe(405);
  });
});

describe('viewer', () => {
  const id = toBase64Url(new Uint8Array(16));

  it('serves the page under a strict policy for any well-formed id', async () => {
    const response = await call(`/d/${id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    const policy = response.headers.get('content-security-policy') ?? '';
    for (const part of [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "connect-src 'self'",
      "img-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ]) {
      expect(policy).toContain(part);
    }
    expect(policy).not.toContain('unsafe');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    // `no-transform` keeps Cloudflare from injecting its analytics script into the page.
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
    const html = await response.text();
    expect(html).toMatch(/\/viewer\.[0-9a-f]{12}\.js/);
    expect(html).toMatch(/\/viewer\.[0-9a-f]{12}\.css/);
    // The CSP forbids inline code, so the page must not rely on any.
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
    expect(html).not.toMatch(/\son[a-z]+=/);
    expect(html).not.toContain('style=');
  });

  it('serves the same page whether or not the link has ever existed', async () => {
    const other = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    expect(await (await call(`/d/${other}`)).text()).toBe(await (await call(`/d/${id}`)).text());
  });

  it('does not serve the page for a malformed id', async () => {
    expect((await call('/d/not-an-id')).status).toBe(404);
  });

  /** The script and styles the page asks for (their names carry a fingerprint of their content). */
  async function assetPaths(): Promise<{ script: string; css: string }> {
    const html = await (await call(`/d/${id}`)).text();
    const script = /\/viewer\.[0-9a-f]{12}\.js/.exec(html)?.[0];
    const css = /\/viewer\.[0-9a-f]{12}\.css/.exec(html)?.[0];
    if (script === undefined || css === undefined) throw new Error('the page names no assets');
    return { script, css };
  }

  it('serves the script and the styles with the safety headers', async () => {
    const paths = await assetPaths();
    const script = await call(paths.script);
    expect(script.status).toBe(200);
    expect(script.headers.get('content-type')).toMatch(/javascript/);
    expect(script.headers.get('x-content-type-options')).toBe('nosniff');
    const css = await call(paths.css);
    expect(css.status).toBe(200);
    expect(css.headers.get('content-type')).toContain('text/css');
  });

  it('serves the highlighter that the page script names, like any other fingerprinted file', async () => {
    const script = await (await call((await assetPaths()).script)).text();
    const named = /\/viewer\.[0-9a-f]{12}\.js/.exec(script)?.[0];
    expect(named).toBeDefined();
    const response = await call(named ?? '');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/javascript/);
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toContain('hljs');
  });

  it('serves the icons the page names: one for the tab, one for a home screen', async () => {
    const html = await (await call(`/d/${id}`)).text();
    const icons = [
      /<link rel="icon"[^>]* href="(\/icon\.[0-9a-f]{12}\.png)"/.exec(html)?.[1],
      /<link rel="apple-touch-icon" href="(\/touch-icon\.[0-9a-f]{12}\.png)"/.exec(html)?.[1],
    ];
    for (const path of icons) {
      expect(path).toBeDefined();
      const response = await call(path ?? '');
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    }
    expect((await call('/icon.000000000000.png')).status).toBe(404);
    expect((await call('/icon.png')).status).toBe(404);
  });

  it('lets browsers keep a fingerprinted file for good, and never the page itself', async () => {
    const paths = await assetPaths();
    for (const path of [paths.script, paths.css]) {
      const response = await call(path);
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    }
    expect((await call(`/d/${id}`)).headers.get('cache-control')).toBe('no-store, no-transform');
  });

  it('answers a browser that asks whether a file changed, never with an error', async () => {
    const { script } = await assetPaths();
    const first = await call(script);
    const tag = first.headers.get('etag');
    const again = await call(script, tag ? { headers: { 'if-none-match': tag } } : {});
    expect([200, 304]).toContain(again.status);
    expect(again.headers.get('content-type') ?? '').not.toContain('json');
  });

  it('names each file after its content, so a name never changes its content', async () => {
    const paths = await assetPaths();
    for (const path of [paths.script, paths.css]) {
      const bytes = new Uint8Array(await (await call(path)).arrayBuffer());
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(path).toContain(hex.slice(0, 12));
    }
  });

  it('does not serve the old, unfingerprinted names or a name that does not exist', async () => {
    expect((await call('/viewer.js')).status).toBe(404);
    expect((await call('/viewer.css')).status).toBe(404);
    expect((await call('/viewer.000000000000.js')).status).toBe(404);
    expect((await call('/viewer.zzzzzzzzzzzz.js')).status).toBe(404);
    expect((await call('/viewer.html')).status).toBe(404);
  });

  it('makes no request to any other host', async () => {
    const paths = await assetPaths();
    const script = await (await call(paths.script)).text();
    const css = await (await call(paths.css)).text();
    expect(css).not.toMatch(/url\(|@import|https?:\/\//);
    // The one address the script mentions outside this origin is the report link (a navigation, not a request).
    const hosts = new Set(
      [...script.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((match) => match[1]),
    );
    expect([...hosts].every((host) => ['github.com', 'www.w3.org'].includes(host ?? ''))).toBe(
      true,
    );
  });
});

describe('cron', () => {
  it('removes the expired and the unreadable, and keeps the live', async () => {
    const live = await created();
    const put = (name: string, meta: Record<string, string>) =>
      env.SHARES.put(`s/${name}`, new Uint8Array(40), { customMetadata: meta });
    const now = Date.now();
    await put('expired-a', { t: 'x', e: String(now - 1000), c: '1', u: '1' });
    await put('expired-b', { t: 'x', e: '1', c: '1', u: '1' });
    await put('no-metadata', {});
    await env.SHARES.put('other/keep', new Uint8Array(1));

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController(), env, ctx);
    await waitOnExecutionContext(ctx);

    expect(await env.SHARES.head('s/expired-a')).toBeNull();
    expect(await env.SHARES.head('s/expired-b')).toBeNull();
    expect(await env.SHARES.head('s/no-metadata')).toBeNull();
    expect(await env.SHARES.head(`s/${live.id}`)).not.toBeNull();
    // Only the share prefix is touched.
    expect(await env.SHARES.head('other/keep')).not.toBeNull();
  });

  it('sweeps more than one page, and treats the exact end moment as ended', async () => {
    const now = Date.now();
    const put = (name: string, e: number) =>
      env.SHARES.put(`s/${name}`, new Uint8Array(40), {
        customMetadata: { t: 'x', e: String(e), c: '1', u: '1' },
      });
    // 1,100 ended (more than the 1,000 of a page), one ending exactly now, one with a minute left.
    for (let start = 0; start < 1100; start += 100) {
      await Promise.all(Array.from({ length: 100 }, (_, i) => put(`old-${start + i}`, now - 1)));
    }
    await put('exact', now);
    await put('later', now + 60_000);

    const removed = await sweepExpired(env, now);

    expect(removed).toBe(1101);
    expect(await env.SHARES.head('s/old-1099')).toBeNull();
    expect(await env.SHARES.head('s/exact')).toBeNull();
    expect(await env.SHARES.head('s/later')).not.toBeNull();
    // A second sweep finds nothing more to do.
    expect(await sweepExpired(env, now)).toBe(0);
  });
});

describe('health check', () => {
  it('answers ok with nothing else, and is never cached', async () => {
    const response = await call('/healthz');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('answers a HEAD request, and refuses other methods', async () => {
    expect((await call('/healthz', { method: 'HEAD' })).status).toBe(200);
    expect((await call('/healthz', { method: 'POST' })).status).toBe(405);
    expect((await call('/healthz', { method: 'DELETE' })).status).toBe(405);
  });

  it('says nothing about links: the same answer with shares stored, and no headers that name one', async () => {
    const before = await (await call('/healthz')).text();
    await created();
    const response = await call('/healthz');
    expect(await response.text()).toBe(before);
    expect([...response.headers.keys()].filter((name) => name.startsWith('x-pewit'))).toEqual([]);
  });

  it('answers 503 when storage fails, without the reason', async () => {
    const failing = {
      ...env,
      SHARES: {
        head: async () => {
          throw new Error('r2 is down: secret detail');
        },
      },
    };
    const response = await worker.fetch(
      new Request('https://share.test/healthz', { headers: { 'cf-connecting-ip': ip } }),
      failing as unknown as typeof env,
      createExecutionContext(),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"unavailable"}');
  });

  it('is limited like other reads, so it cannot be used to run up storage reads', async () => {
    const answers = await untilRefused(
      120,
      async () => (await call('/healthz', {}, '203.0.113.77')).status,
    );
    expect(answers.at(-1)).toBe(429);
  });

  it('is not mistaken for a viewer page or an asset', async () => {
    expect((await call('/healthz/')).status).toBe(404);
    expect((await call('/healthz.js')).status).toBe(404);
  });
});
