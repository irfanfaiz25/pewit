import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerAad, fromBase64Url, markToken, open, seal } from '../../format.mjs';
import { MAX_ANSWER_BLOB } from '../../src/limits';
import { cleanName, MAX_SAY, readAnswer, writeAnswer, type Answer } from '../../viewer/answers';
import { findingsLink } from '../../viewer/link';
import { imageType, pictureStore } from '../../viewer/pictures';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(__dirname, `../../vectors/${name}`), 'utf8'));
const parts = JSON.parse(readFileSync(resolve(__dirname, '../../vectors/parts.json'), 'utf8')) as {
  key: string;
  file: { id: string; blob: string; plaintext: string };
  answer: { share: string; finding: string; blob: string };
  said: { share: string; finding: string; blob: string; plaintext: string };
};
const key = fromBase64Url(parts.key);
const { share, finding } = parts.answer;
const link = () => findingsLink(share, key);
const respond = (...responses: (Response | Error)[]) => {
  const fake = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = responses.shift();
    if (!next || next instanceof Error) throw next ?? new TypeError('nothing more');
    return next;
  });
  vi.stubGlobal('fetch', fake);
  return fake;
};
const marksOf = (...marks: { key: string; answer: string; rev: string }[]) =>
  new Response(JSON.stringify({ marks }), { headers: { etag: '"t1"' } });
afterEach(() => vi.unstubAllGlobals());

describe('what the page asks of the service', () => {
  it('opens an answer Pewit’s vector holds, and keeps the revision of one it cannot open', async () => {
    const swapped = '0f1e2d3c4b5a6978';
    respond(
      marksOf(
        { key: finding, answer: parts.answer.blob, rev: 'a' },
        { key: swapped, answer: parts.answer.blob, rev: 'b' },
      ),
    );
    const marks = await link().marks();
    expect(marks.get(finding)).toEqual({
      rev: 'a',
      answer: { round: 2, state: 'fixed', by: 'Budi 🛠' },
    });
    // The same blob under another finding does not open: the service cannot move an answer.
    expect(marks.get(swapped)).toEqual({ rev: 'b', answer: null });
  });

  it('asks only for news the second time', async () => {
    const fake = respond(
      marksOf({ key: finding, answer: parts.answer.blob, rev: 'a' }),
      new Response(null, { status: 304 }),
    );
    const one = link();
    const first = await one.marks();
    expect(await one.marks()).toBe(first);
    expect(fake.mock.calls[1]?.[1].headers).toEqual({ 'if-none-match': '"t1"' });
  });

  it('asks for everything again after an answer: that one may be removed, and the tag was from before it', async () => {
    const fake = respond(
      marksOf(),
      new Response(JSON.stringify({ rev: 'r' })),
      new Response(JSON.stringify({ marks: [] }), { headers: { etag: '"t1"' } }),
    );
    const one = link();
    await one.marks();
    await one.answer(finding, { round: 1, state: 'fixed', by: 'Budi' }, null);
    expect((await one.marks()).size).toBe(0);
    expect(fake.mock.calls[2]?.[1].headers).toBeUndefined();
  });

  it('works where AbortSignal.timeout is missing (Safari 15), and gives up on a silent service', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('AbortSignal', class {});
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_done, fail) =>
          init.signal?.addEventListener('abort', () => fail(new Error())),
        ),
    );
    const asked = expect(link().marks()).rejects.toMatchObject({ trouble: 'offline' });
    await vi.advanceTimersByTimeAsync(30_000);
    await asked;
    vi.useRealTimers();
  });

  it('sends an answer encrypted, with the token and the answer it saw, and never the key', async () => {
    const fake = respond(
      new Response(JSON.stringify({ at: 1, rev: 'r1' })),
      new Response(JSON.stringify({ at: 2, rev: 'r2' })),
    );
    const one = link();
    const answer = { round: 1, state: 'fixed', by: 'Sari' } as const;
    expect(await one.answer(finding, answer, null)).toEqual({ rev: 'r1', answer });
    await one.answer(finding, { ...answer, state: 'open' }, 'r1');
    const [url, init] = fake.mock.calls[0] ?? [];
    expect(url).toBe(`/api/v1/shares/${share}/marks/${finding}`);
    expect(init?.headers).toEqual({
      authorization: `Bearer ${await markToken(key)}`,
      'content-type': 'application/octet-stream',
      'if-none-match': '*',
    });
    expect(fake.mock.calls[1]?.[1].headers).toMatchObject({ 'if-match': '"r1"' });
    const plain = await open(key, init?.body as Uint8Array, answerAad(share, finding));
    expect(readAnswer(new TextDecoder().decode(plain))).toEqual(answer);
    expect(JSON.stringify(fake.mock.calls)).not.toContain(parts.key);
  });

  it('opens a picture only under its own name', async () => {
    const blob = () => new Response(fromBase64Url(parts.file.blob) as Uint8Array<ArrayBuffer>);
    respond(blob(), blob());
    const bytes = await link().picture(parts.file.id);
    expect(new TextDecoder().decode(bytes)).toBe(parts.file.plaintext);
    await expect(link().picture('AAAAAAAAAAAAAAAAAAAAAA')).rejects.toThrow();
  });

  it('says why something failed', async () => {
    const cases = { 403: 'refused', 404: 'gone', 409: 'conflict', 429: 'busy', 500: 'error' };
    for (const [status, trouble] of Object.entries(cases)) {
      respond(new Response('', { status: Number(status) }));
      await expect(link().marks()).rejects.toMatchObject({ trouble });
    }
    respond(new TypeError('failed'));
    await expect(link().list()).rejects.toMatchObject({ trouble: 'offline' });
  });
});

describe('an answer and a name', () => {
  it('are taken only as Pewit and the page make them', () => {
    expect(readAnswer('x')).toBeNull();
    for (const wrong of [
      { v: 2, round: 1, state: 'fixed', by: 'a' },
      { v: 1, round: 0, state: 'fixed', by: 'a' },
      { v: 1, round: 1, state: 'done', by: 'a' },
      { v: 1, round: 1, state: 'fixed', by: {} },
    ])
      expect(readAnswer(JSON.stringify(wrong))).toBeNull();
  });

  it('are read as Pewit reads them (answers.json)', () => {
    const { cases } = read('answers.json') as { cases: { answer: string; read: unknown }[] };
    expect(cases.length).toBeGreaterThan(20);
    for (const { answer, read: expected } of cases)
      expect(readAnswer(answer), answer).toEqual(expected);
  });

  it('are version 1 without a text, and name its writer only when that is somebody else', () => {
    const { plaintext } = parts.said;
    const said = readAnswer(plaintext) as Answer;
    expect(writeAnswer(said)).toBe(plaintext);
    const { say, ...answer } = said;
    expect(JSON.parse(writeAnswer(answer))).toEqual({ v: 1, ...answer });
    if (!say) throw new Error('the vector has a text');
    const own = writeAnswer({ ...answer, say: { ...say, by: answer.by } });
    expect((JSON.parse(own) as { say: object }).say).not.toHaveProperty('by');
    expect(readAnswer(own)?.say?.by).toBe(answer.by);
  });

  it('is one line of at most 60 characters that turns nothing around', () => {
    expect(cleanName(' a\n\u202eb\u0000 ')).toBe('a b');
    expect([...cleanName('🛠'.repeat(90))]).toHaveLength(60);
    expect(cleanName('👩‍💻')).toBe('👩‍💻');
  });

  it('fits in what the service takes, however it is written', async () => {
    const by = cleanName('"'.repeat(60));
    const blob = await seal(
      key,
      new TextEncoder().encode(
        JSON.stringify({ v: 1, round: 99999, state: 'fixed', by: by || '🛠' }),
      ),
      undefined,
      answerAad(share, finding),
    );
    expect(blob.length).toBeLessThanOrEqual(1024);
  });

  it('fits with the longest text and two names, in characters of any size', async () => {
    for (const character of ['🛠', '"', 'é', 'a\n']) {
      const text = character.repeat(MAX_SAY).slice(0, MAX_SAY * character.length);
      const say = { id: 'A'.repeat(22), kind: 'question', text } as const;
      const answer = writeAnswer({
        ...{ round: 99999, state: 'fixed', by: '🛠'.repeat(60) },
        say: { ...say, by: '🌍'.repeat(60) },
      });
      const sent = readAnswer(answer) as Answer;
      expect([...(sent.say?.text ?? '')].length).toBeGreaterThanOrEqual(MAX_SAY - 1);
      const plain = new TextEncoder().encode(writeAnswer(sent));
      const blob = await seal(key, plain, undefined, answerAad(share, finding));
      expect(blob.length).toBeLessThanOrEqual(MAX_ANSWER_BLOB);
    }
  });
});

describe('the pictures', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

  it('are PNG or JPEG by how they start, and nothing else', () => {
    expect(imageType(png)).toBe('image/png');
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    for (const text of ['<svg xmlns="x">', 'GIF89a', ''])
      expect(imageType(new TextEncoder().encode(text))).toBeNull();
  });

  it('come a few at a time, once each, again after a failure, and are let go of', async () => {
    let made = 0;
    const revoked: string[] = [];
    vi.stubGlobal('URL', {
      createObjectURL: () => `blob:${(made += 1)}`,
      revokeObjectURL: (url: string) => revoked.push(url),
    });
    let now = 0;
    let most = 0;
    let broken = true;
    const get = vi.fn(async (file: string) => {
      most = Math.max(most, (now += 1));
      await Promise.resolve();
      now -= 1;
      if (file === '3' && broken) throw new Error('offline');
      return png;
    });
    const store = pictureStore(get);
    const names = Array.from({ length: 12 }, (_, index) => String(index));
    const results = await Promise.allSettled([...names, '0'].map((name) => store.load(name)));
    expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(12);
    expect(most).toBe(4);
    broken = false;
    await expect(store.load('3')).resolves.toMatch(/^blob:/);
    const first = await store.load('0');
    store.keep(new Set(['1']));
    await vi.waitFor(() => expect(revoked).toHaveLength(11));
    expect(revoked).toContain(first);
  });
});
