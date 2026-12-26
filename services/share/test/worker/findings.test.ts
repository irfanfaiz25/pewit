import { env, exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  answerAad,
  fileAad,
  fromBase64Url,
  markToken,
  open,
  seal,
  toBase64Url,
  tokenHash,
} from '../../format.mjs';
import { sweepExpired } from '../../src/cron';
import { MAX_ANSWER_BLOB, MAX_BLOB, MAX_FILES, MAX_MARKS } from '../../src/limits';

// Pictures and answers of a list of findings (D-157): every route, every refusal, and what is left after a link ends.

const octets = { 'content-type': 'application/octet-stream' };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const text = (value: string) => new TextEncoder().encode(value);
const newFile = () => toBase64Url(random(16));
const FINDING = 'a1b2c3d4e5f60718';
const OTHER = '0f1e2d3c4b5a6978';
const FIRST = { 'if-none-match': '*' };

let counter = 0;
let ip = '';
beforeEach(() => {
  counter += 1;
  ip = `192.0.2.${counter}`;
});

function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', ip);
  return exports.default.fetch(
    new Request(`https://share.test/api/v1/shares${path}`, { ...init, headers }),
  );
}

interface Link {
  id: string;
  deleteToken: string;
  key: Uint8Array;
  mark: string;
}

/** A link, with answers on unless asked otherwise. */
async function link(answers = true): Promise<Link> {
  const key = random(32);
  const mark = await markToken(key);
  const response = await call('?expiresInDays=7', {
    method: 'POST',
    headers: { ...octets, ...(answers ? { 'x-pewit-mark-hash': await tokenHash(mark) } : {}) },
    body: await seal(key, text('list')),
  });
  expect(response.status).toBe(201);
  const { id, deleteToken } = (await response.json()) as { id: string; deleteToken: string };
  return { id, deleteToken, key, mark };
}

const picture = (from: Link, file: string, content = 'picture') =>
  seal(from.key, text(content), undefined, fileAad(file));
const answer = (from: Link, state: 'fixed' | 'open' = 'fixed', finding = FINDING) =>
  seal(
    from.key,
    text(JSON.stringify({ v: 1, round: 1, state, by: 'Budi' })),
    undefined,
    answerAad(from.id, finding),
  );

const putFile = (
  to: Link,
  file: string,
  body: Uint8Array,
  headers: Record<string, string> = bearer(to.deleteToken),
) => call(`/${to.id}/files/${file}`, { method: 'PUT', headers: { ...octets, ...headers }, body });
const putMark = (
  to: Link,
  body: Uint8Array,
  seen: Record<string, string> = FIRST,
  { finding = FINDING, token = to.mark as string | null } = {},
) =>
  call(`/${to.id}/marks/${finding}`, {
    method: 'PUT',
    headers: { ...octets, ...(token === null ? {} : bearer(token)), ...seen },
    body,
  });
interface Mark {
  key: string;
  answer: string;
  at: number;
  rev: string;
}
const marksOf = async (from: Link) =>
  ((await (await call(`/${from.id}/marks`)).json()) as { marks: Mark[] }).marks;
const count = async (prefix: string) => (await env.SHARES.list({ prefix })).objects.length;

/** Moves the end of a link into the past, as time would. */
async function end(of: Link): Promise<void> {
  const head = await env.SHARES.head(`s/${of.id}`);
  await env.SHARES.put(`s/${of.id}`, new Uint8Array(40), {
    customMetadata: { ...head?.customMetadata, e: String(Date.now() - 1) },
  });
}

describe('pictures', () => {
  it('stores one and gives it back exactly; it opens only under its own id', async () => {
    const to = await link();
    const file = newFile();
    const blob = await picture(to, file);
    expect((await putFile(to, file, blob)).status).toBe(204);
    const read = await call(`/${to.id}/files/${file}`);
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('application/octet-stream');
    expect(read.headers.get('cache-control')).toBe('no-store');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
    const bytes = new Uint8Array(await read.arrayBuffer());
    expect(bytes).toEqual(blob);
    expect(new TextDecoder().decode(await open(to.key, bytes, fileAad(file)))).toBe('picture');
    await expect(open(to.key, bytes, fileAad(newFile()))).rejects.toThrow();
  });

  it('can be sent again: a retry succeeds and the last one stays', async () => {
    const to = await link();
    const file = newFile();
    expect((await putFile(to, file, await picture(to, file, 'one'))).status).toBe(204);
    const again = await picture(to, file, 'two');
    expect((await putFile(to, file, again)).status).toBe(204);
    const read = await call(`/${to.id}/files/${file}`);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(again);
    expect(await count(`f/${to.id}/`)).toBe(1);
  });

  it('needs the delete token: 401 without one, 403 with another or with the mark token', async () => {
    const to = await link();
    const file = newFile();
    const blob = await picture(to, file);
    expect((await putFile(to, file, blob, {})).status).toBe(401);
    expect((await putFile(to, file, blob, bearer(toBase64Url(random(32))))).status).toBe(403);
    expect((await putFile(to, file, blob, bearer(to.mark))).status).toBe(403);
    expect(await count(`f/${to.id}/`)).toBe(0);

    await putFile(to, file, blob);
    const remove = (headers = {}) => call(`/${to.id}/files/${file}`, { method: 'DELETE', headers });
    expect((await remove()).status).toBe(401);
    expect((await remove(bearer(to.mark))).status).toBe(403);
    expect(await count(`f/${to.id}/`)).toBe(1);
  });

  it('refuses a bad id, type, size and version', async () => {
    const to = await link();
    const file = newFile();
    const blob = await picture(to, file);
    for (const bad of ['short', 'a'.repeat(23)])
      expect((await putFile(to, bad, blob)).status).toBe(400);
    const typed = await putFile(to, file, blob, {
      ...bearer(to.deleteToken),
      'content-type': 'image/png',
    });
    expect(typed.status).toBe(415);
    expect((await putFile(to, file, new Uint8Array(3))).status).toBe(400);
    expect((await putFile(to, file, new Uint8Array(100))).status).toBe(400);
    const big = new Uint8Array(MAX_BLOB + 1);
    big[0] = 1;
    expect((await putFile(to, file, big)).status).toBe(413);
    expect((await putFile(to, file, big.subarray(0, MAX_BLOB))).status).toBe(204);
  });

  it('removes one, also twice, and leaves the others', async () => {
    const to = await link();
    const [a, b] = [newFile(), newFile()];
    await putFile(to, a, await picture(to, a));
    await putFile(to, b, await picture(to, b));
    for (let twice = 0; twice < 2; twice += 1) {
      const response = await call(`/${to.id}/files/${a}`, {
        method: 'DELETE',
        headers: bearer(to.deleteToken),
      });
      expect(response.status).toBe(204);
    }
    expect((await call(`/${to.id}/files/${a}`)).status).toBe(404);
    expect((await call(`/${to.id}/files/${b}`)).status).toBe(200);
  });

  it('takes 200 of a link and no more, but still replaces one of them', async () => {
    const to = await link();
    const own = newFile();
    await putFile(to, own, await picture(to, own));
    await Promise.all(
      Array.from({ length: MAX_FILES - 1 }, () =>
        env.SHARES.put(`f/${to.id}/${newFile()}`, new Uint8Array(40)),
      ),
    );
    const more = newFile();
    const refused = await putFile(to, more, await picture(to, more));
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({ error: 'too_many' });
    expect((await putFile(to, own, await picture(to, own, 'new'))).status).toBe(204);
    // Another link is not affected.
    const other = await link();
    expect((await putFile(other, more, await picture(other, more))).status).toBe(204);
  });

  it('has a limit of its own, so a page full of pictures does not use up the one for links', async () => {
    const to = await link();
    const file = newFile();
    await putFile(to, file, await picture(to, file));
    const answers = await Promise.all(
      Array.from({ length: 250 }, async () => {
        const response = await call(`/${to.id}/files/${file}`);
        await response.arrayBuffer();
        return response.status;
      }),
    );
    expect(answers.every((status) => status === 200)).toBe(true);
    expect((await call(`/${to.id}`)).status).toBe(200);
  });
});

describe('answers', () => {
  it('stores one with the time of the service, and gives it back to open', async () => {
    const to = await link();
    const before = Date.now();
    const blob = await answer(to);
    const response = await putMark(to, blob);
    expect(response.status).toBe(200);
    const { at, rev } = (await response.json()) as { at: number; rev: string };
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    const marks = await marksOf(to);
    expect(marks).toEqual([{ key: FINDING, answer: toBase64Url(blob), at, rev }]);
    const plain = await open(
      to.key,
      fromBase64Url(marks[0]?.answer ?? ''),
      answerAad(to.id, FINDING),
    );
    expect(JSON.parse(new TextDecoder().decode(plain))).toMatchObject({
      state: 'fixed',
      by: 'Budi',
    });
  });

  it('is empty without answers, and says 304 until something changes', async () => {
    const to = await link();
    const tag = async () => (await call(`/${to.id}/marks`)).headers.get('etag') ?? '';
    const ask = (etag: string) => call(`/${to.id}/marks`, { headers: { 'if-none-match': etag } });
    expect(await marksOf(to)).toEqual([]);
    const seen = [await tag()];
    expect((await ask(seen[0] ?? '')).status).toBe(304);

    const { rev } = (await (await putMark(to, await answer(to))).json()) as { rev: string };
    expect((await ask(seen[0] ?? '')).status).toBe(200);
    seen.push(await tag());
    await putMark(to, await answer(to, 'open'), { 'if-match': `"${rev}"` });
    seen.push(await tag());
    await call(`/${to.id}/marks/${FINDING}`, {
      method: 'DELETE',
      headers: bearer(to.deleteToken),
    });
    expect(new Set(seen).size).toBe(3);
    expect(await tag()).toBe(seen[0]);
    // A proxy on the way may make the tag weak.
    const weak = await ask(`W/${seen[0]}`);
    expect(weak.status).toBe(304);
    expect(await weak.text()).toBe('');
    expect(weak.headers.get('cache-control')).toBe('no-store');
  });

  it('tells the later of two developers, and changes nothing', async () => {
    const to = await link();
    const first = await answer(to);
    const { rev } = (await (await putMark(to, first)).json()) as { rev: string };
    // Both saw no answer.
    expect((await putMark(to, await answer(to))).status).toBe(409);
    expect((await marksOf(to))[0]?.answer).toBe(toBase64Url(first));
    // Both saw the first answer.
    const second = await answer(to, 'open');
    expect((await putMark(to, second, { 'if-match': `"${rev}"` })).status).toBe(200);
    const late = await putMark(to, await answer(to), { 'if-match': `"${rev}"` });
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: 'conflict' });
    expect((await marksOf(to))[0]?.answer).toBe(toBase64Url(second));
    // Answers to another finding do not get in the way.
    expect(
      (await putMark(to, await answer(to, 'fixed', OTHER), FIRST, { finding: OTHER })).status,
    ).toBe(200);
  });

  it('cannot replace an answer that was removed', async () => {
    const to = await link();
    const { rev } = (await (await putMark(to, await answer(to))).json()) as { rev: string };
    await call(`/${to.id}/marks/${FINDING}`, {
      method: 'DELETE',
      headers: bearer(to.deleteToken),
    });
    expect((await putMark(to, await answer(to), { 'if-match': `"${rev}"` })).status).toBe(409);
    expect(await marksOf(to)).toEqual([]);
  });

  it('needs the mark token: 401 without one, 403 with another or with the delete token', async () => {
    const to = await link();
    const blob = await answer(to);
    for (const [token, status] of [
      [null, 401],
      ['nope', 401],
      [toBase64Url(random(32)), 403],
      [to.deleteToken, 403],
      [toBase64Url(to.key), 403],
    ] as const)
      expect((await putMark(to, blob, FIRST, { token })).status).toBe(status);
    expect(await marksOf(to)).toEqual([]);
  });

  it('refuses a writer that does not say what it saw', async () => {
    const to = await link();
    const blob = await answer(to);
    const wrong: Record<string, string>[] = [
      {},
      { 'if-match': '*' },
      { 'if-match': 'abc' },
      { 'if-none-match': '"abc"' },
      { 'if-match': `"${'a'.repeat(32)}"`, 'if-none-match': '*' },
    ];
    for (const seen of wrong) expect((await putMark(to, blob, seen)).status).toBe(400);
    expect(await marksOf(to)).toEqual([]);
  });

  it('refuses a bad finding, type, size and version', async () => {
    const to = await link();
    const blob = await answer(to);
    for (const finding of ['x', 'A1B2C3D4E5F60718', `${FINDING}0`])
      expect((await putMark(to, blob, FIRST, { finding })).status).toBe(400);
    expect((await putMark(to, blob, { ...FIRST, 'content-type': 'application/json' })).status).toBe(
      415,
    );
    expect((await putMark(to, new Uint8Array(3))).status).toBe(400);
    expect((await putMark(to, new Uint8Array(100))).status).toBe(400);
    const most = new Uint8Array(MAX_ANSWER_BLOB + 1);
    most[0] = 1;
    expect((await putMark(to, most)).status).toBe(413);
    // The largest one fits in the metadata of an object.
    expect((await putMark(to, most.subarray(0, MAX_ANSWER_BLOB))).status).toBe(200);
  });

  it('are removed only with the delete token, also twice', async () => {
    const to = await link();
    await putMark(to, await answer(to));
    const remove = (headers = {}) =>
      call(`/${to.id}/marks/${FINDING}`, { method: 'DELETE', headers });
    expect((await remove()).status).toBe(401);
    expect((await remove(bearer(to.mark))).status).toBe(403);
    expect(await marksOf(to)).toHaveLength(1);
    expect((await remove(bearer(to.deleteToken))).status).toBe(204);
    expect((await remove(bearer(to.deleteToken))).status).toBe(204);
    expect(await marksOf(to)).toEqual([]);
  });

  it('reads all of a full list at once, and takes no more', async () => {
    const to = await link();
    const largest = toBase64Url(new Uint8Array(MAX_ANSWER_BLOB));
    for (let start = 0; start < MAX_MARKS; start += 100)
      await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          env.SHARES.put(`m/${to.id}/${(start + i).toString(16).padStart(16, '0')}`, random(40), {
            customMetadata: { a: largest, u: '1' },
          }),
        ),
      );
    const marks = await marksOf(to);
    expect(marks).toHaveLength(MAX_MARKS);
    expect(new Set(marks.map((mark) => mark.key)).size).toBe(MAX_MARKS);
    expect((await putMark(to, await answer(to))).status).toBe(413);
    // One that is there can still be changed.
    const { key, rev } = marks[0] as Mark;
    const changed = await putMark(
      to,
      await answer(to, 'open', key),
      { 'if-match': `"${rev}"` },
      { finding: key },
    );
    expect(changed.status).toBe(200);
  });
});

describe('answers on and off', () => {
  const update = async (to: Link, headers: Record<string, string>, query = '') =>
    call(`/${to.id}${query}`, {
      method: 'PUT',
      headers: { ...octets, ...bearer(to.deleteToken), ...headers },
      body: await seal(to.key, text('list 2')),
    });
  const metaOf = async (of: Link) => (await env.SHARES.head(`s/${of.id}`))?.customMetadata;

  it('keeps only a hash of the mark token, and nothing for a link without answers', async () => {
    const on = await link();
    expect((await metaOf(on))?.m).toBe(await tokenHash(on.mark));
    expect(JSON.stringify(await metaOf(on))).not.toContain(on.mark);
    const off = await link(false);
    expect(Object.keys((await metaOf(off)) ?? {}).sort()).toEqual(['c', 'e', 't', 'u']);
  });

  it('refuses answers to a link without them, and still reads as empty', async () => {
    const to = await link(false);
    expect((await putMark(to, await answer(to))).status).toBe(403);
    expect(await marksOf(to)).toEqual([]);
  });

  it('stays on through an update and through extending', async () => {
    const to = await link();
    expect((await update(to, {})).status).toBe(200);
    expect((await update(to, {}, '?expiresInDays=30')).status).toBe(200);
    const fresh = await link();
    const extended = await call(`/${fresh.id}?expiresInDays=30`, {
      method: 'PATCH',
      headers: bearer(fresh.deleteToken),
    });
    expect(extended.status).toBe(200);
    for (const of of [to, fresh]) expect((await putMark(of, await answer(of))).status).toBe(200);
  });

  it('is turned off and on with an update; what was answered before can still be read', async () => {
    const to = await link();
    await putMark(to, await answer(to));
    expect((await update(to, { 'x-pewit-mark-hash': 'none' })).status).toBe(200);
    expect(
      (await putMark(to, await answer(to, 'fixed', OTHER), FIRST, { finding: OTHER })).status,
    ).toBe(403);
    expect(await marksOf(to)).toHaveLength(1);
    await update(to, { 'x-pewit-mark-hash': await tokenHash(to.mark) });
    expect(
      (await putMark(to, await answer(to, 'fixed', OTHER), FIRST, { finding: OTHER })).status,
    ).toBe(200);
  });

  it('refuses a hash that is none, before anything is written', async () => {
    for (const hash of ['x', '', 'NONE', 'a'.repeat(44)]) {
      const response = await call('?expiresInDays=7', {
        method: 'POST',
        headers: { ...octets, 'x-pewit-mark-hash': hash },
        body: await seal(random(32), text('x')),
      });
      expect(response.status).toBe(400);
    }
    const to = await link();
    const before = (await env.SHARES.head(`s/${to.id}`))?.etag;
    expect((await update(to, { 'x-pewit-mark-hash': 'x' })).status).toBe(400);
    expect((await env.SHARES.head(`s/${to.id}`))?.etag).toBe(before);
  });
});

describe('a link that is gone', () => {
  const full = async () => {
    const to = await link();
    const file = newFile();
    await putFile(to, file, await picture(to, file));
    await putMark(to, await answer(to));
    return { to, file };
  };
  /** Every route of a part, with the right tokens. */
  const everyRoute = async ({ to, file }: { to: Link; file: string }) => [
    (await call(`/${to.id}/files/${file}`)).status,
    (await putFile(to, file, await picture(to, file))).status,
    (await call(`/${to.id}/marks`)).status,
    (await putMark(to, await answer(to))).status,
  ];
  const parts = async (of: Link) => (await count(`f/${of.id}/`)) + (await count(`m/${of.id}/`));

  it('takes its pictures and answers with it, and only its own', async () => {
    const removed = await full();
    const other = await full();
    const response = await call(`/${removed.to.id}`, {
      method: 'DELETE',
      headers: bearer(removed.to.deleteToken),
    });
    expect(response.status).toBe(204);
    expect(await parts(removed.to)).toBe(0);
    expect(await everyRoute(removed)).toEqual([404, 404, 404, 404]);
    expect(await parts(other.to)).toBe(2);
    for (const part of [`files/${removed.file}`, `marks/${FINDING}`])
      expect((await call(`/${removed.to.id}/${part}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('answers 404 for every part once it ended, and cleans up in the background', async () => {
    const ended = await full();
    await end(ended.to);
    expect(await parts(ended.to)).toBe(2);
    expect(await everyRoute(ended)).toEqual([404, 404, 404, 404]);
    await expect.poll(() => parts(ended.to)).toBe(0);
  });

  it('answers 404 for a malformed and an unknown link', async () => {
    const some = await link();
    for (const id of ['short', newFile()])
      expect(await everyRoute({ to: { ...some, id }, file: newFile() })).toEqual([
        404, 404, 404, 404,
      ]);
  });

  it('is cleaned up daily, with parts that lost their link; live links keep theirs', async () => {
    const now = Date.now();
    await sweepExpired(env, now);
    const live = await full();
    const ended = await full();
    const lost = await full();
    await end(ended.to);
    // Written while the link was being removed.
    await env.SHARES.delete(`s/${lost.to.id}`);
    expect(await sweepExpired(env, Date.now())).toBe(1 + 2 + 2);
    expect(await parts(ended.to)).toBe(0);
    expect(await parts(lost.to)).toBe(0);
    expect(await parts(live.to)).toBe(2);
    expect((await call(`/${live.to.id}/files/${live.file}`)).status).toBe(200);
    expect(await sweepExpired(env, Date.now())).toBe(0);
  });

  it('asks for a link that was made while the clean-up ran before it removes a part', async () => {
    const late = await full();
    // The listing of links does not have it yet.
    const blind = {
      ...env,
      SHARES: new Proxy(env.SHARES, {
        get(bucket, name) {
          if (name === 'list')
            return async (options: R2ListOptions) =>
              options.prefix === 's/'
                ? { objects: [], truncated: false, delimitedPrefixes: [] }
                : bucket.list(options);
          const value: unknown = Reflect.get(bucket, name);
          return typeof value === 'function' ? value.bind(bucket) : value;
        },
      }),
    };
    await sweepExpired(blind, Date.now());
    expect(await parts(late.to)).toBe(2);
  });

  it('is gone even when its parts cannot be removed; the clean-up takes them later', async () => {
    const { to, file } = await full();
    const { removeLink } = await import('../../src/parts');
    const broken = {
      ...env,
      SHARES: {
        delete: (keys: string | string[]) => env.SHARES.delete(keys),
        list: async () => {
          throw new Error('r2 is busy');
        },
      } as unknown as R2Bucket,
    };
    await removeLink(broken, to.id);
    expect(await everyRoute({ to, file })).toEqual([404, 404, 404, 404]);
    expect(await parts(to)).toBe(2);
    await sweepExpired(env, Date.now());
    expect(await parts(to)).toBe(0);
  });
});

describe('two changes of a link at once', () => {
  it('says conflict, and not gone, when the content changed while its end was moved', async () => {
    const to = await link();
    const { extendShare } = await import('../../src/shares');
    const racing = {
      ...env,
      SHARES: new Proxy(env.SHARES, {
        get(bucket, name) {
          if (name === 'get')
            return async (key: string) => {
              await bucket.put(key, await seal(to.key, text('newer')), {
                customMetadata: (await bucket.head(key))?.customMetadata,
              });
              return bucket.get(key);
            };
          const value: unknown = Reflect.get(bucket, name);
          return typeof value === 'function' ? value.bind(bucket) : value;
        },
      }),
    };
    const request = new Request('https://share.test/x?expiresInDays=30', {
      method: 'PATCH',
      headers: bearer(to.deleteToken),
    });
    const context = { waitUntil: () => undefined } as unknown as ExecutionContext;
    expect((await extendShare(request, racing, context, to.id, Date.now())).status).toBe(409);
    expect((await call(`/${to.id}`)).status).toBe(200);
  });
});

describe('routes', () => {
  it('knows which methods a part takes, and no other paths', async () => {
    const to = await link();
    const allow = async (path: string, method: string) => {
      const response = await call(`/${to.id}/${path}`, { method });
      expect(response.status).toBe(405);
      return response.headers.get('allow');
    };
    expect(await allow(`files/${newFile()}`, 'POST')).toBe('GET, PUT, DELETE');
    expect(await allow('marks', 'DELETE')).toBe('GET');
    expect(await allow(`marks/${FINDING}`, 'GET')).toBe('PUT, DELETE');
    for (const path of ['files', 'files/', 'marks/', 'other', `files/${newFile()}/x`, ''])
      expect((await call(`/${to.id}/${path}`)).status).toBe(404);
  });
});
