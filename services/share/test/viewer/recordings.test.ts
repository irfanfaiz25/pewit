import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findingsView, parseFindings, picturesOf, type SharedVideo } from '../../viewer/findings';
import { LinkError } from '../../viewer/link';
import { lengthOf, megabytes, type PlayOptions } from '../../viewer/player';
import { recordingStore } from '../../viewer/recordings';

const { plaintext } = JSON.parse(
  readFileSync(resolve(__dirname, '../../vectors/v4-video.json'), 'utf8'),
) as { plaintext: string };
const read = (text = plaintext) => {
  const list = parseFindings(text);
  if (!list) throw new Error('the list must be readable');
  return list;
};
type Json = Record<string, unknown>;
/** The vector with another `video` on the first picture. */
const withVideo = (value: unknown) => {
  const data = JSON.parse(plaintext) as { items: { picture: Json }[] };
  if (data.items[0]) data.items[0].picture['video'] = value;
  return read(JSON.stringify(data)).items[0]?.picture;
};

describe('a recording in a shared list', () => {
  it('is read as Pewit makes it', () => {
    const videos = read().items.map((item) => picturesOf(item).map(({ video }) => video));
    expect(videos).toEqual([
      [
        {
          parts: ['ExQVFhcYGRobHB0eHyAhIg', 'FBUWFxgZGhscHR4fICEiIw', 'FRYXGBkaGxwdHh8gISIjJA'],
          ...{ bytes: 2500000, ms: 12000 },
        },
      ],
      [undefined, { parts: ['FhcYGRobHB0eHyAhIiMkJQ'], bytes: 640000, ms: 30900 }],
      [undefined],
    ]);
  });

  it('is left out when it is not what Pewit makes, and the picture stays', () => {
    const good = { parts: ['a', 'b'], bytes: 8 * 1024 * 1024, ms: 31000 };
    expect(withVideo(good)?.video).toEqual(good);
    const ten = Array.from({ length: 10 }, (_, at) => `p${at}`);
    expect(withVideo({ ...good, parts: ten })?.video?.parts).toEqual(ten);
    for (const wrong of [
      ...[null, 'x', [], 7, {}],
      { ...good, parts: [] },
      { ...good, parts: 'a' },
      { ...good, parts: [...ten, 'p10'] },
      { ...good, parts: ['a', 'a'] },
      { ...good, parts: ['a', '../b'] },
      { ...good, parts: ['a', 7] },
      { ...good, bytes: 0 },
      { ...good, bytes: 8 * 1024 * 1024 + 1 },
      { ...good, bytes: 1.5 },
      { ...good, ms: 0 },
      { ...good, ms: 31001 },
      { ...good, ms: '9' },
    ])
      expect(withVideo(wrong)).toEqual({
        ...{ file: 'EBESExQVFhcYGRobHB0eHw', width: 1600, height: 900 },
      });
  });

  it('is the first one only, when a finding has more', () => {
    const data = JSON.parse(plaintext) as { items: Json[] };
    const picture = data.items[0]?.['picture'];
    const text = JSON.stringify({
      ...data,
      items: [{ ...data.items[0], more: [{ ...(picture as Json), file: 'x' }] }],
    });
    const [item] = read(text).items;
    expect(item && picturesOf(item).map(({ video }) => video !== undefined)).toEqual([true, false]);
  });

  it('says how long and how large it is', () => {
    expect([200, 12_400, 30_900, 61_000].map(lengthOf)).toEqual(['0:01', '0:12', '0:31', '1:01']);
    expect([10, 2_540_000, 8_388_608].map(megabytes)).toEqual(['0.1', '2.5', '8.4']);
  });
});

/** Pieces that together start as an MP4 does. */
const PIECES: Record<string, string> = { a: '\0\0\0\x18ftypis', b: 'om and ', c: 'the rest' };
const bytesOf = (text: string) => new Uint8Array(new TextEncoder().encode(text));
const video: SharedVideo = { parts: ['a', 'b', 'c'], bytes: 25, ms: 2000 };

describe('fetching a recording', () => {
  let made: Blob[] = [];
  const revoked = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    made = [];
    revoked.mockClear();
    URL.createObjectURL = (blob) => `blob:${made.push(blob as Blob)}`;
    URL.revokeObjectURL = revoked;
  });
  afterEach(() => vi.useRealTimers());

  /** A service where some files fail that many times first. */
  const service = (fails: Record<string, number> = {}, why = new LinkError('offline')) =>
    vi.fn((file: string) => {
      const left = fails[file] ?? 0;
      fails[file] = left - 1;
      return left > 0 ? Promise.reject(why) : Promise.resolve(bytesOf(PIECES[file] ?? ''));
    });
  const settle = async <T>(work: Promise<T>) => {
    const end = Promise.allSettled([work]);
    await vi.runAllTimersAsync();
    return (await end)[0];
  };

  it('puts the pieces together in their order, whatever arrives first', async () => {
    const slow = (file: string) =>
      new Promise<Uint8Array<ArrayBuffer>>((done) =>
        setTimeout(() => done(bytesOf(PIECES[file] ?? '')), file === 'a' ? 900 : 10),
      );
    const heard: number[] = [];
    const store = recordingStore(slow);
    const end = await settle(store.load(video, (part) => heard.push(part)));
    expect(end).toEqual({ status: 'fulfilled', value: 'blob:1' });
    expect(made[0]?.type).toBe('video/mp4');
    expect(made[0]?.size).toBe(25);
    const text = await new Promise((done) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.readAsText(made[0] as Blob);
      void vi.runAllTimersAsync();
    });
    expect(text).toBe('\0\0\0\x18ftypisom and the rest');
    expect(heard).toEqual([0, 7 / 25, 15 / 25, 1]);
    // Played again: it is there.
    expect(await store.load(video, () => undefined)).toBe('blob:1');
  });

  it('asks again for a piece that failed, three times at most', async () => {
    const fetching = service({ b: 2 });
    const end = await settle(recordingStore(fetching).load(video, () => undefined));
    expect(end?.status).toBe('fulfilled');
    expect(fetching.mock.calls.filter(([file]) => file === 'b')).toHaveLength(3);

    const never = service({ b: 99 });
    expect((await settle(recordingStore(never).load(video, () => undefined)))?.status).toBe(
      'rejected',
    );
    expect(never.mock.calls.filter(([file]) => file === 'b')).toHaveLength(3);
  });

  it('goes on with what is missing the next time', async () => {
    const fetching = service({ b: 3 });
    const store = recordingStore(fetching);
    expect((await settle(store.load(video, () => undefined)))?.status).toBe('rejected');
    fetching.mockClear();
    const heard: number[] = [];
    const end = await settle(store.load(video, (part) => heard.push(part)));
    expect(end?.status).toBe('fulfilled');
    expect(fetching.mock.calls).toEqual([['b']]);
    expect(heard).toEqual([18 / 25, 1]);
  });

  it('does not ask a link again that ended', async () => {
    const fetching = service({ a: 9 }, new LinkError('gone'));
    expect((await settle(recordingStore(fetching).load(video, () => undefined)))?.status).toBe(
      'rejected',
    );
    expect(fetching.mock.calls.filter(([file]) => file === 'a')).toHaveLength(1);
  });

  it('refuses one of another size, and one that is not an MP4', async () => {
    const fetching = service();
    const store = recordingStore(fetching);
    for (const wrong of [
      { ...video, bytes: 24 },
      { ...video, parts: ['b', 'a', 'c'] },
    ])
      expect((await settle(store.load(wrong, () => undefined)))?.status).toBe('rejected');
    expect(made).toEqual([]);
    // Nothing of a wrong one is kept.
    fetching.mockClear();
    await settle(store.load({ ...video, bytes: 24 }, () => undefined));
    expect(fetching).toHaveBeenCalledTimes(3);
  });

  it('fetches at most three at once', async () => {
    let now = 0;
    let most = 0;
    const parts = Array.from({ length: 10 }, (_, at) => `p${at}`);
    const store = recordingStore(async (file) => {
      most = Math.max(most, (now += 1));
      await new Promise((done) => setTimeout(done, 5));
      now -= 1;
      return bytesOf(file === 'p0' ? '\0\0\0\x18ftyp' : 'xxxxxxxx');
    });
    const end = await settle(store.load({ parts, bytes: 80, ms: 1 }, () => undefined));
    expect(end?.status).toBe('fulfilled');
    expect(most).toBe(3);
  });

  it('lets go of the address of one that left the list, also while it is on its way', async () => {
    const store = recordingStore(service());
    const first = store.load(video, () => undefined);
    store.keep(new Set(['a', 'b', 'c']));
    await settle(first);
    expect(revoked).not.toHaveBeenCalled();
    store.keep(new Set(['a', 'b']));
    await vi.runAllTimersAsync();
    expect(revoked).toHaveBeenCalledWith('blob:1');
    const second = store.load(video, () => undefined);
    store.keep(new Set());
    await settle(second);
    expect(revoked).toHaveBeenCalledWith('blob:2');
  });
});

describe('a recording on its card', () => {
  const play = vi.fn(() => Promise.resolve());
  const pause = vi.fn();
  let can = 'maybe';
  beforeEach(() => {
    can = 'maybe';
    play.mockClear();
    pause.mockClear();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation(
      () => can as CanPlayTypeResult,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const view = (options?: PlayOptions, language = 'en') => {
    const { article } = findingsView(read(), {
      language,
      load: () => Promise.resolve('data:image/png;base64,AA'),
      ...(options && { play: options }),
    });
    document.body.replaceChildren(article);
    const [first, second, third] = [...article.querySelectorAll<HTMLElement>('li.finding')];
    if (!first || !second || !third) throw new Error('three cards');
    return { first, second, third };
  };
  const button = (card: HTMLElement) => card.querySelector<HTMLButtonElement>('.play');
  const words = (card: HTMLElement, part: string) => card.querySelector(part)?.textContent;

  it('only says that there is one where it is not played', () => {
    const { first, second, third } = view();
    expect(words(first, '.recording')).toBe('Recording 0:12, 2.5 MB, no sound');
    expect(words(second, '.recording')).toBe('Recording 0:31, 0.6 MB, no sound');
    expect(third.querySelector('.recording, .frame')).toBeNull();
    expect(document.querySelector('.play, video')).toBeNull();
    expect(second.querySelectorAll('.strip button')[1]?.getAttribute('aria-label')).toBe(
      'Picture 2 of 2, recording',
    );
    expect(words(view(undefined, 'id').first, '.recording')).toBe(
      'Rekaman 0:12, 2,5 MB, tanpa suara',
    );
  });

  it('fetches it only when asked, says how far it is, and plays it in place', async () => {
    let arrive: (address: string) => void = () => undefined;
    let progress: (part: number) => void = () => undefined;
    const load = vi.fn((_: SharedVideo, hear: (part: number) => void) => {
      progress = hear;
      return new Promise<string>((resolve) => (arrive = resolve));
    });
    const { first } = view({ load, download: true });
    expect(load).not.toHaveBeenCalled();
    expect(button(first)?.getAttribute('aria-label')).toBe(
      'Play the recording: Totalnya melompat ☕',
    );
    button(first)?.focus();
    button(first)?.click();
    button(first)?.click();
    expect(load).toHaveBeenCalledTimes(1);
    progress(0.409);
    expect(words(first, '[role=status]')).toBe('Loading 40%');
    expect(button(first)?.getAttribute('aria-disabled')).toBe('true');
    arrive('blob:here');
    await vi.waitFor(() => expect(first.querySelector('video')).not.toBeNull());
    const screen = first.querySelector('video');
    expect(screen?.src).toBe('blob:here');
    expect(screen?.getAttribute('aria-label')).toBe('Recording of “Totalnya melompat ☕”');
    expect([screen?.controls, screen?.muted, screen?.hasAttribute('playsinline')]).toEqual([
      true,
      true,
      true,
    ]);
    expect(document.activeElement).toBe(screen);
    expect(play).toHaveBeenCalledTimes(1);
    expect(first.querySelector('figure')?.classList.contains('playing')).toBe(true);
    const save = first.querySelector<HTMLAnchorElement>('a.save');
    expect([save?.getAttribute('href'), save?.download]).toEqual([
      'blob:here',
      'Totalnya-melompat-☕.mp4',
    ]);
    // The picture stays for paper.
    expect(first.querySelector('.frame img')).not.toBeNull();
  });

  it('says so when it could not be fetched, and tries again', async () => {
    const load = vi.fn(() => Promise.resolve('blob:x')).mockRejectedValueOnce(new Error('offline'));
    const { first } = view({ load });
    button(first)?.click();
    await vi.waitFor(() =>
      expect(words(first, '[role=status]')).toBe('The recording could not be loaded.'),
    );
    expect(button(first)?.hasAttribute('aria-disabled')).toBe(false);
    const again = first.querySelector<HTMLButtonElement>('.recording .again');
    expect(again?.textContent).toBe('Try again');
    again?.focus();
    again?.click();
    await vi.waitFor(() => expect(first.querySelector('video')).not.toBeNull());
    expect(document.activeElement).toBe(first.querySelector('video'));
    // No download where it is not offered.
    expect(first.querySelector('a.save')).toBeNull();
  });

  it('offers the file when the browser cannot play it', async () => {
    const options = { load: () => Promise.resolve('blob:x'), download: true };
    const one = view(options).first;
    button(one)?.focus();
    button(one)?.click();
    await vi.waitFor(() => expect(one.querySelector('video')).not.toBeNull());
    one.querySelector('video')?.dispatchEvent(new Event('error'));
    expect(one.querySelector('video')).toBeNull();
    expect(one.querySelector('figure')?.classList.contains('playing')).toBe(false);
    expect(words(one, '[role=status]')).toBe('This browser cannot play the recording.');
    expect(document.activeElement).toBe(one.querySelector('a.save'));

    can = '';
    const two = view(options, 'id').first;
    button(two)?.click();
    await vi.waitFor(() => expect(words(two, 'a.save')).toBe('Unduh'));
    expect(two.querySelector('video')).toBeNull();
    expect(words(two, '[role=status]')).toBe('Browser ini tidak dapat memutar rekaman.');
  });

  it('stops when another picture is looked at, also before it is there', async () => {
    let arrive: (address: string) => void = () => undefined;
    const load = () => new Promise<string>((resolve) => (arrive = resolve));
    const { second } = view({ load });
    const small = [...second.querySelectorAll<HTMLButtonElement>('.strip button')];
    small[1]?.click();
    button(second)?.click();
    small[0]?.click();
    arrive('blob:x');
    await vi.waitFor(() => expect(second.querySelector('video')).not.toBeNull());
    expect(play).not.toHaveBeenCalled();
    small[1]?.click();
    expect(pause).not.toHaveBeenCalled();
    small[0]?.click();
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('can be played when its picture could not be opened', async () => {
    const { article } = findingsView(read(), {
      language: 'en',
      load: () => Promise.reject(new Error('gone')),
      play: { load: () => Promise.resolve('blob:x') },
    });
    document.body.replaceChildren(article);
    const first = article.querySelector<HTMLElement>('li.finding');
    await vi.waitFor(() => expect(first?.querySelector('.gone')).not.toBeNull());
    first?.querySelector<HTMLButtonElement>('.play')?.click();
    await vi.waitFor(() => expect(first?.querySelector('video')).not.toBeNull());
    // Asked for again meanwhile: it goes on playing.
    const screen = first?.querySelector('video');
    first?.querySelector<HTMLButtonElement>('.frame .again')?.click();
    await vi.waitFor(() => expect(first?.querySelector('.gone')).not.toBeNull());
    expect(first?.querySelector('video')).toBe(screen);
  });
});
