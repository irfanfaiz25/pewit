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

    async function open(markdown: string, title = 'Plan', sharedAt = Date.UTC(2026, 11, 18)) {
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
        'Updated Dec 18, 2026 · 1 min read',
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
      expect(document.querySelector('.meta')?.textContent).toBe('Updated Dec 18, 2026');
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
