import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromBase64Url, seal, toBase64Url } from '../../format.mjs';

// The whole viewer against the shared test vector: the page a person sees for each kind of link.

const vector = JSON.parse(readFileSync(resolve(process.cwd(), 'vectors/v1.json'), 'utf8')) as {
  key: string;
  blob: string;
};
const ID = 'AAAAAAAAAAAAAAAAAAAAAA';

function arrange(path: string, hash: string): void {
  document.body.innerHTML = '<main id="app"><p id="status">Opening…</p></main>';
  history.replaceState(null, '', `${path}${hash}`);
}

function answer(response: Response | Error): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  );
}

async function run(): Promise<void> {
  vi.resetModules();
  await import('../../viewer/main');
  await vi.waitFor(() => expect(document.getElementById('status')).toBeNull());
}

const blobResponse = (expiresAt = Date.UTC(2027, 0, 5)) =>
  new Response(fromBase64Url(vector.blob), {
    headers: { 'x-pewit-expires-at': String(expiresAt) },
  });

beforeEach(() => {
  vi.stubGlobal('navigator', { language: 'en-US' });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const bundleVector = JSON.parse(
  readFileSync(resolve(process.cwd(), 'vectors/v2.json'), 'utf8'),
) as { key: string; blob: string };

describe('a link of several docs', () => {
  async function openBundle(search = '') {
    arrange(`/d/${ID}${search}`, `#${bundleVector.key}`);
    answer(new Response(fromBase64Url(bundleVector.blob)));
    await run();
  }
  const titleOf = () => document.querySelector('h1.title')?.textContent;

  it('opens the first doc and lists every doc of the link, the open one marked', async () => {
    await openBundle();
    expect(titleOf()).toBe('Wi-Fi cart');
    const names = [...document.querySelectorAll('nav.bundle li')].map((li) => li.textContent);
    expect(names).toEqual(['Wi-Fi cart', 'API', 'Setup ☕']);
    expect(document.querySelector('nav.bundle [aria-current="page"]')?.textContent).toBe(
      'Wi-Fi cart',
    );
    expect(document.querySelector('nav.bundle')?.getAttribute('aria-label')).toBe(
      'Docs in this link',
    );
  });

  it('opens the doc the query names, and the first one for a query it cannot use', async () => {
    await openBundle('?doc=2');
    expect(titleOf()).toBe('Setup ☕');
    expect(document.title).toBe('Setup ☕');
    for (const search of ['?doc=7', '?doc=x', '?doc=-1', '?doc=01x', '?other=1']) {
      await openBundle(search);
      expect(titleOf()).toBe('Wi-Fi cart');
    }
  });

  it('moves between docs in place, keeps the key in every address and never fetches again', async () => {
    await openBundle();
    const fetched = vi.mocked(fetch).mock.calls.length;
    const link = document.querySelector<HTMLAnchorElement>('article a.bundle-link');
    expect(link?.getAttribute('href')).toBe(`/d/${ID}?doc=1#${bundleVector.key}`);
    link?.click();
    expect(titleOf()).toBe('API');
    expect(location.search).toBe('?doc=1');
    expect(location.hash).toBe(`#${bundleVector.key}`);
    // The doc links back to the first one.
    document.querySelector<HTMLAnchorElement>('article a.bundle-link')?.click();
    expect(titleOf()).toBe('Wi-Fi cart');
    expect(location.search).toBe('');
    expect(vi.mocked(fetch).mock.calls.length).toBe(fetched);
    // The browser's back button goes to the doc before.
    history.back();
    await vi.waitFor(() => expect(titleOf()).toBe('API'));
  });

  it('gives each doc its own ticks and leaves the first doc the name it always had', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
      key: (index: number) => [...kept.keys()][index] ?? null,
      get length() {
        return kept.size;
      },
    });
    await openBundle('?doc=2');
    expect(document.querySelectorAll('article li.task')).toHaveLength(2);
    document.querySelector<HTMLElement>('article li.task .box:not(.done)')?.click();
    expect([...kept.keys()]).toEqual([`pewit.share.ticks.${ID}.2`]);
  });

  it('shows a plain link of one doc as before: no list of docs', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(blobResponse());
    await run();
    expect(document.querySelector('nav.bundle')).toBeNull();
  });
});

describe('a link of findings', () => {
  const read = (file: string) =>
    JSON.parse(readFileSync(resolve(process.cwd(), `vectors/${file}`), 'utf8')) as {
      key: string;
      blob: string;
      plaintext: string;
    };
  const v4 = read('v4.json');

  async function openList(body: Uint8Array<ArrayBuffer>, key = v4.key) {
    arrange(`/d/${ID}`, `#${key}`);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/marks')
          ? new Response('{"marks":[]}', { headers: { etag: '"x"' } })
          : new Response(body, { headers: { 'x-pewit-expires-at': '1799000000000' } }),
      ),
    );
    await run();
  }
  const sealed = async (patch: object) =>
    seal(
      fromBase64Url(v4.key),
      new TextEncoder().encode(JSON.stringify({ ...JSON.parse(v4.plaintext), ...patch })),
    );

  it('shows the cards of the vector with marking, page options and the end date', async () => {
    await openList(fromBase64Url(v4.blob) as Uint8Array<ArrayBuffer>);
    expect(document.title).toBe('Office / New checkout');
    expect(document.querySelectorAll('li.finding')).toHaveLength(2);
    expect(document.querySelectorAll('.actions button')).toHaveLength(2);
    expect(document.querySelector('header .tools .agent-copy button')).not.toBeNull();
    expect(document.querySelector('footer')).not.toBeNull();
    for (const [url] of vi.mocked(fetch).mock.calls) {
      expect(String(url)).toMatch(new RegExp(`^/api/v1/shares/${ID}(/marks|/files/[\\w-]+)?$`));
      expect(String(url)).not.toContain(v4.key);
    }
  });

  it('says that the pictures are on their way, and that a newer link needs a newer page', async () => {
    await openList(await sealed({ preparing: true, items: [] }));
    expect(document.querySelector('.notice h1')?.textContent).toBe('Almost ready');
    await openList(await sealed({ v: 5 }));
    expect(document.querySelector('.notice h1')?.textContent).toBe('This page is out of date');
  });
});

describe('viewer', () => {
  it('opens a link made by the vector: title, content and the end date', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(blobResponse());
    await run();
    expect(document.querySelector('h1.title')?.textContent).toBe('Catatan harian 📝');
    expect(document.title).toBe('Catatan harian 📝');
    expect(document.querySelector('article h1')?.textContent).toBe('Hari ini');
    expect(document.querySelector('article strong')?.textContent).toBe('telepon');
    expect(document.querySelector('footer')?.textContent).toContain('January 5, 2027');
    const report = document.querySelector<HTMLAnchorElement>('footer a');
    expect(report?.href).toContain(encodeURIComponent(ID));
    // A report names the id, never the key.
    expect(report?.href).not.toContain(vector.key);
  });

  it('asks only this origin, for the id, and never sends the key', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(blobResponse());
    await run();
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`/api/v1/shares/${ID}`);
    expect(String(url)).not.toContain(vector.key);
    expect(init).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  });

  it('says the link is incomplete when the key is missing or malformed, without asking the server', async () => {
    for (const hash of ['', '#', '#short', `#${vector.key}x`, `#${vector.key}=`]) {
      arrange(`/d/${ID}`, hash);
      answer(blobResponse());
      await run();
      expect(document.querySelector('.notice h1')?.textContent).toBe('This link is incomplete');
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it('says the link is incomplete for a wrong key', async () => {
    arrange(`/d/${ID}`, `#${'B'.repeat(43)}`);
    answer(blobResponse());
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('This link is incomplete');
  });

  it('says the link is no longer active when the server has none', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response('{"error":"not_found"}', { status: 404 }));
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('This link is no longer active');
  });

  it('tells a failed connection from a server error', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new TypeError('failed to fetch'));
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('No connection');

    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response('', { status: 500 }));
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('Something went wrong');
  });

  it('is incomplete when what was stored is not a payload', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response(new Uint8Array(40)));
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('This link is incomplete');
  });

  it('sets the language of the page to the one it speaks', async () => {
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response('', { status: 404 }));
    await run();
    expect(document.documentElement.lang).toBe('en');
    vi.stubGlobal('navigator', { language: 'id-ID' });
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response('', { status: 404 }));
    await run();
    expect(document.documentElement.lang).toBe('id');
  });

  it('speaks Indonesian in an Indonesian browser', async () => {
    vi.stubGlobal('navigator', { language: 'id-ID' });
    arrange(`/d/${ID}`, `#${vector.key}`);
    answer(new Response('', { status: 404 }));
    await run();
    expect(document.querySelector('.notice h1')?.textContent).toBe('Tautan ini tidak aktif lagi');
  });

  describe('the reading aids', () => {
    const KEY = new Uint8Array(32).fill(7);

    async function open(markdown: string, title = 'Plan', sharedAt = Date.UTC(2025, 11, 18)) {
      const payload = JSON.stringify({ v: 1, kind: 'doc', title, markdown, sharedAt });
      arrange(`/d/${ID}`, `#${toBase64Url(KEY)}`);
      answer(new Response(await seal(KEY, new TextEncoder().encode(payload))));
      await run();
    }

    it('shows the date, the reading time, the contents, a callout, a copy button and the task count', async () => {
      await open(
        '## One\n\n> [!WARNING]\n> Careful.\n\n## Two\n\n```\ncode\n```\n\n## Three\n\n- [x] a\n- [ ] b\n',
      );
      expect(document.querySelector('.meta')?.textContent).toBe(
        'Updated Dec 18, 2025 · 1 min read',
      );
      expect(document.querySelectorAll('nav.toc a')).toHaveLength(3);
      expect(document.querySelector('.layout')?.classList.contains('with-toc')).toBe(true);
      expect(document.querySelector('.callout-warning .callout-title')?.textContent).toBe(
        'Warning',
      );
      expect(document.querySelector('.code button.copy')).not.toBeNull();
      expect(document.querySelector('.progress')?.textContent).toBe('1 of 2 done');
    });

    it('keeps the key in the address after all of it', async () => {
      await open('## One\n\n## Two\n\n## Three\n');
      document.querySelector<HTMLAnchorElement>('nav.toc a')?.click();
      expect(location.hash).toBe(`#${toBase64Url(KEY)}`);
    });

    it('leaves out the contents of a short doc, in the page’s own layout', async () => {
      await open('Just a line.\n');
      expect(document.querySelector('nav.toc')).toBeNull();
      expect(document.querySelector('.layout')?.classList.contains('with-toc')).toBe(false);
      expect(document.querySelector('.meta')).not.toBeNull();
    });

    it('speaks Indonesian in the aids', async () => {
      vi.stubGlobal('navigator', { language: 'id-ID' });
      await open('## A\n\n## B\n\n## C\n\n> [!TIP]\n> x\n\n- [ ] a\n- [x] b\n');
      expect(document.querySelector('nav.toc')?.getAttribute('aria-label')).toBe('Di halaman ini');
      expect(document.querySelector('.callout-title')?.textContent).toBe('Tips');
      expect(document.querySelector('.progress')?.textContent).toBe('1 dari 2 selesai');
      expect(document.querySelector('.meta')?.textContent).toContain('menit baca');
    });

    it('handles an empty doc', async () => {
      await open('');
      expect(document.querySelector('article')?.textContent).toBe('');
      expect(document.querySelector('nav.toc')).toBeNull();
      expect(document.querySelector('.meta')?.textContent).toBe('Updated Dec 18, 2025');
    });

    it('opens a long doc with many headings, tables, code and tasks', async () => {
      const section = (n: number) =>
        `## Section ${n}\n\n${'word '.repeat(150)}\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n\`\`\`\ncode ${n}\n\`\`\`\n\n- [ ] task ${n}a\n- [ ] task ${n}b\n`;
      await open(Array.from({ length: 25 }, (_, n) => section(n)).join('\n'));
      expect(document.querySelectorAll('nav.toc a')).toHaveLength(25);
      expect(document.querySelectorAll('.code')).toHaveLength(25);
      expect(document.querySelectorAll('.progress')).toHaveLength(25);
      expect(document.querySelector('.meta')?.textContent).toMatch(/\b2[01] min read/);
    });
  });

  describe('page options', () => {
    const KEY = new Uint8Array(32).fill(9);
    const open = async () => {
      const payload = JSON.stringify({
        v: 1,
        kind: 'doc',
        title: 'T',
        markdown: '# Hi\n',
        sharedAt: 1,
      });
      arrange(`/d/${ID}`, `#${toBase64Url(KEY)}`);
      answer(new Response(await seal(KEY, new TextEncoder().encode(payload))));
      await run();
    };
    beforeEach(() => {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.removeAttribute('data-size');
    });

    it('shows the options under the title and starts from the system settings', async () => {
      await open();
      expect(document.querySelector('header .tools')).not.toBeNull();
      expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    });

    it('applies the kept theme and size, even to a page that says the link is gone', async () => {
      const kept = JSON.stringify({ theme: 'dark', size: 'large' });
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => (key === 'pewit.share.prefs' ? kept : null),
        setItem: () => undefined,
        removeItem: () => undefined,
        key: () => null,
        length: 0,
      });
      arrange(`/d/${ID}`, `#${vector.key}`);
      answer(new Response('', { status: 404 }));
      await run();
      expect(document.querySelector('.notice')).not.toBeNull();
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.getAttribute('data-size')).toBe('large');
    });
  });
});
