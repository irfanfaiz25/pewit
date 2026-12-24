import type { Page } from '@playwright/test';
import { expect, makeLink, makeListLink, randomAddress, SAMPLE, test } from './link';

// The viewer in two real browsers. Each test opens its own freshly sealed link. What is checked here cannot be
// checked in jsdom: layout, focus, scrolling, the clipboard, downloads, storage across a reload and what the
// browser itself refuses (the CSP).

interface Watch {
  requests: string[];
  problems: string[];
}

/** Records every request, every dialog and every console error, so a test can say none was unexpected. */
function watch(page: Page): Watch {
  const seen: Watch = { requests: [], problems: [] };
  page.on('request', (request) => seen.requests.push(request.url()));
  page.on('dialog', (dialog) => {
    seen.problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  page.on('pageerror', (error) => seen.problems.push(`error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') seen.problems.push(`console: ${message.text()}`);
  });
  return seen;
}

async function open(page: Page, baseURL: string, markdown = SAMPLE, title = 'Plan') {
  const link = await makeLink(baseURL, markdown, title);
  await page.goto(link.path);
  await expect(page.locator('h1.title')).toHaveText(title);
  return link;
}

test.describe('a shared doc', () => {
  test('shows every part, with no request to anyone but its own origin and nothing unexpected', async ({
    page,
    baseURL,
  }) => {
    const seen = watch(page);
    await open(page, baseURL ?? '');
    await expect(page.locator('nav.toc a')).toHaveCount(4);
    await expect(page.locator('.callout-warning .callout-title')).toHaveText('Warning');
    await expect(page.locator('.table-wrap table')).toBeVisible();
    await expect(page.locator('.meta')).toContainText('min read');
    // The highlighter arrives after the page, for the block that names a language.
    await expect(page.locator('pre code.hljs')).toBeVisible();
    await expect(page.locator('.progress')).toHaveText('1 of 3 done');
    await expect(page.getByText('Catatan 📝 — “kutipan” 日本語 ñ')).toBeVisible();

    const origin = new URL(baseURL ?? '').origin;
    expect(seen.requests.filter((url) => !url.startsWith(origin))).toEqual([]);
    expect(seen.problems).toEqual([]);
  });

  test('keeps a table’s words whole and scrolls it inside its own box', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const wide = `# Wide\n\n| ID | Description | Owner | Status | Priority | Notes |\n|---|---|---|---|---|---|\n| MOB-008 | A long description that needs room to be read in full | Someone | Done | High | Some longer notes here |\n`;
    await open(page, baseURL ?? '', wide, 'Wide');
    const box = page.locator('.table-wrap');
    await expect(box).toHaveAttribute('role', 'region');
    const scrolls = await box.evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(scrolls).toBe(true);
    const page_ = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(page_).toBeLessThanOrEqual(390);
  });

  test('fits a narrow window and a 200% zoom without sideways scrolling', async ({
    page,
    baseURL,
  }) => {
    for (const width of [320, 640]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, baseURL ?? '');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `width ${width}`).toBeLessThanOrEqual(width);
    }
  });

  test('follows a link to a heading without changing the address, and focuses the heading', async ({
    page,
    baseURL,
  }) => {
    const link = await open(page, baseURL ?? '');
    const before = page.url();
    await page.getByRole('link', { name: 'link to a heading' }).click();
    await expect(page.locator('#h-details')).toBeFocused();
    expect(page.url()).toBe(before);
    expect(new URL(page.url()).hash).toBe(`#${link.key}`);
    // A reload of the same address still opens the doc.
    await page.reload();
    await expect(page.locator('h1.title')).toHaveText('Plan');
  });

  test('moves to a section from the contents, and marks where the reader is', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1400, height: 500 });
    await open(page, baseURL ?? '');
    await expect(page.locator('pre code.hljs')).toBeVisible();
    await page.locator('nav.toc').getByRole('link', { name: 'Accents' }).click();
    await expect(page.locator('#h-accents')).toBeFocused();
    await expect(page.locator('nav.toc [aria-current="location"]')).toHaveText('Accents');
  });

  test('turns a link to another file into text, and opens outside links safely', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL ?? '');
    await expect(page.locator('.unlinked')).toHaveText('file link');
    const outside = page.getByRole('link', { name: 'outside link' });
    await expect(outside).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(outside).toHaveAttribute('href', 'https://example.com/page');
  });

  test('ticks a task with the mouse and with the keyboard, and remembers it after a reload', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL ?? '');
    const boxes = page.getByRole('checkbox');
    await boxes.nth(1).click();
    await expect(page.locator('.progress')).toHaveText('2 of 3 done');
    await boxes.nth(2).focus();
    await page.keyboard.press('Space');
    await expect(page.locator('.progress')).toHaveText('3 of 3 done');
    await page.reload();
    await expect(boxes.nth(1)).toHaveAttribute('aria-checked', 'true');
    await expect(boxes.nth(2)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.progress')).toHaveText('3 of 3 done');
  });

  test('copies a code block: the original text, or a clear message where the browser refuses', async ({
    page,
    baseURL,
    context,
    browserName,
  }) => {
    if (browserName === 'chromium')
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, baseURL ?? '');
    await page.getByRole('button', { name: 'Copy code' }).click();
    const status = page.locator('.code [role="status"]');
    await expect(status).not.toHaveText('');
    if (browserName === 'chromium') {
      await expect(status).toHaveText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        '// note\nexport const add = (a, b) => a + b;',
      );
    }
  });

  test('downloads the markdown exactly as it was shared, accents included', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL ?? '');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('button', { name: /^Markdown/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Plan.md');
    const path = await file.path();
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(path, 'utf8')).toBe(SAMPLE);
  });

  test('changes the theme and the text size at once, and keeps them after a reload', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL ?? '');
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.getByRole('button', { name: 'Light' }).click();
    const light = await background();
    await page.getByRole('button', { name: 'Dark' }).click();
    expect(await background()).not.toBe(light);
    await page.getByRole('button', { name: 'Large text' }).click();
    const size = () => page.evaluate(() => getComputedStyle(document.body).fontSize);
    expect(parseFloat(await size())).toBeGreaterThan(17);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(parseFloat(await size())).toBeGreaterThan(17);
  });

  test('follows the system theme and Reduce Motion by default', async ({ page, baseURL }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await open(page, baseURL ?? '');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(22, 21, 19)',
    );
    await page.getByRole('link', { name: 'link to a heading' }).click();
    await expect(page.locator('#h-details')).toBeFocused();
  });

  test('prints light and plain, in a dark browser too', async ({ page, baseURL }) => {
    await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
    await open(page, baseURL ?? '');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(255, 255, 255)',
    );
    await expect(page.locator('.tools')).toBeHidden();
    await expect(page.locator('nav.toc')).toBeHidden();
    await expect(page.locator('.copy')).toBeHidden();
    // An outside link shows its address; a link inside the page does not (it holds the key).
    const outside = await page
      .getByRole('link', { name: 'outside link' })
      .evaluate((node) => getComputedStyle(node, '::after').content);
    expect(outside).toContain('https://example.com/page');
    const inside = await page
      .getByRole('link', { name: 'link to a heading' })
      .evaluate((node) => getComputedStyle(node, '::after').content);
    expect(['none', 'normal']).toContain(inside);
  });

  test('exports a PDF without the key, and gives the address back', async ({ page, baseURL }) => {
    const link = await makeLink(baseURL ?? '', `${SAMPLE}\n[Other](?doc=1)\n`, 'Plan', [
      { title: 'Other', markdown: 'Second' },
    ]);
    await page.goto(link.path);
    // What the browser does around its print window, with a note of what it would put on paper.
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
        const links = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
        Object.assign(window, { onPaper: [location.href, ...links].join(' ') });
        window.dispatchEvent(new Event('afterprint'));
      };
    });
    const button = page.getByRole('button', { name: 'Export' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: /^PDF/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    const paper = await page.evaluate(() => (window as unknown as { onPaper: string }).onPaper);
    expect(paper).toContain('#h-details');
    expect(paper).not.toContain(link.key);
    expect(new URL(page.url()).hash).toBe(`#${link.key}`);
    await page.reload();
    await expect(page.locator('h1.title')).toHaveText('Plan');
  });

  test('keeps a table of many columns on the paper', async ({ page, baseURL }) => {
    const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
    const cells = ['MOB-001', 'Integration', 'A long description of what it does', 'Mobile team'];
    const more = [
      'In progress',
      '2026-12-01',
      '2026-12-11',
      '`/api/v1/integrations/{id}/callback`',
    ];
    const all = [...cells, ...more, 'Check it again'];
    const table = [row(all.map((_, i) => `Column ${i}`)), row(all.map(() => '---')), row(all)];
    await open(page, baseURL ?? '', table.join('\n'));
    // The width of A4 between the margins of the page, in CSS pixels.
    await page.setViewportSize({ width: 672, height: 900 });
    await page.emulateMedia({ media: 'print' });
    const over = await page
      .locator('.table-wrap')
      .evaluate((wrap) => wrap.scrollWidth - wrap.clientWidth);
    expect(over).toBeLessThanOrEqual(1);
  });

  test('keeps the Export menu inside a narrow screen', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await open(page, baseURL ?? '');
    await page.getByRole('button', { name: 'Export' }).click();
    const box = await page.locator('.export-panel').boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(320);
  });

  test('speaks Indonesian to an Indonesian browser, and says so in the page’s language', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      locale: 'id-ID',
      extraHTTPHeaders: { 'cf-connecting-ip': randomAddress() },
    });
    const page = await context.newPage();
    await open(page, baseURL ?? '');
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await expect(page.getByRole('button', { name: 'Ekspor' })).toBeVisible();
    await expect(page.locator('.callout-warning .callout-title')).toHaveText('Peringatan');
    await context.close();
  });

  test('is reachable by keyboard: contents, options, tasks and code, in a sensible order', async ({
    page,
    baseURL,
    browserName,
  }) => {
    // Safari does not Tab to links and buttons unless the reader turns that on (Option+Tab otherwise), so this order
    // is checked in Chromium here and by hand in Safari (docs/TESTING.md).
    test.skip(browserName === 'webkit', 'Safari tabs to form fields only by default');
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, baseURL ?? '');
    const stops: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      stops.push(
        await page.evaluate(() => {
          const node = document.activeElement;
          return node
            ? `${node.tagName.toLowerCase()}:${(node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 24)}`
            : '';
        }),
      );
    }
    const first = (needle: string) => stops.findIndex((stop) => stop.includes(needle));
    expect(first('Export')).toBeGreaterThanOrEqual(0);
    expect(first('Export')).toBeLessThan(first('Copy code'));
    expect(first('Overview')).toBeGreaterThanOrEqual(0);
    expect(first('write')).toBeGreaterThan(first('Copy code'));
  });

  test('has one main region, a footer, a doc heading structure and a labelled contents', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL ?? '');
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.locator('footer')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'On this page' })).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // The page's own title comes first, and no heading level is skipped inside the doc.
    const levels = await page.evaluate(() =>
      [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1])),
    );
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1)
      expect((levels[i] ?? 0) - (levels[i - 1] ?? 0)).toBeLessThanOrEqual(1);
  });
});

test.describe('hostile content', () => {
  const HOSTILE = `# Hostile

<script>window.__pwned = 1</script>
<img src=x onerror="window.__pwned = 2">
<iframe src="https://example.com"></iframe>

[js](javascript:window.__pwned=3) [data](data:text/html,<script>1</script>) <a href="javascript:1">raw</a>

[heading](#h-hostile "x" onclick=alert(1)) [![img](https://example.com/p.png)](https://example.com)

> [!NOTE]
> <b onmouseover="window.__pwned=4">hover</b>

| a | b |
|---|---|
| <svg onload="window.__pwned=5"> | <style>body{display:none}</style> |

\`\`\`html
<script>window.__pwned = 6</script><img src=x onerror="window.__pwned = 7">
\`\`\`

- [ ] <input onfocus="window.__pwned=8" autofocus>
`;

  test('runs nothing, loads nothing, and shows the markup as text', async ({ page, baseURL }) => {
    const seen = watch(page);
    await open(page, baseURL ?? '', HOSTILE, 'Hostile');
    await expect(page.locator('pre code.hljs')).toBeVisible();
    await page.locator('article').hover();
    await page.mouse.move(10, 10);
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>)['__pwned']),
    ).toBeUndefined();
    const counts = await page.evaluate(() => ({
      script: document.querySelectorAll(
        'article script, article iframe, article svg, article style, article input, article img',
      ).length,
      handlers: [...document.querySelectorAll('*')].filter((el) =>
        [...el.attributes].some((a) => a.name.startsWith('on')),
      ).length,
      styles: document.querySelectorAll('[style]').length,
      badLinks: [...document.querySelectorAll('a')].filter((a) =>
        /^(javascript|data):/i.test(a.getAttribute('href') ?? ''),
      ).length,
    }));
    expect(counts).toEqual({ script: 0, handlers: 0, styles: 0, badLinks: 0 });
    const origin = new URL(baseURL ?? '').origin;
    expect(seen.requests.filter((url) => !url.startsWith(origin))).toEqual([]);
    // The code block shows its markup as text, and the page was not hidden by the hostile style.
    await expect(page.locator('pre code')).toContainText('<script>window.__pwned = 6</script>');
    await expect(page.locator('h1.title')).toBeVisible();
    expect(seen.problems.filter((problem) => !problem.includes('Content Security Policy'))).toEqual(
      [],
    );
  });
});

test.describe('links that do not open', () => {
  test('says a removed or unknown link is no longer active', async ({ page }) => {
    await page.goto('/d/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    await expect(
      page.getByRole('heading', { name: 'This link is no longer active' }),
    ).toBeVisible();
  });

  test('says a link without its key, or with a wrong one, is incomplete', async ({
    page,
    baseURL,
  }) => {
    const link = await makeLink(baseURL ?? '', SAMPLE);
    await page.goto(link.path.split('#')[0] ?? '');
    await expect(page.getByRole('heading', { name: 'This link is incomplete' })).toBeVisible();
    await page.goto(`${link.path.split('#')[0]}#${'A'.repeat(43)}`);
    await expect(page.getByRole('heading', { name: 'This link is incomplete' })).toBeVisible();
  });

  test('still shows the reader’s theme on such a page', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('pewit.share.prefs', JSON.stringify({ theme: 'dark', size: 'medium' })),
    );
    await page.goto('/d/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('the service itself', () => {
  test('answers the health check, and sends the safety headers with the page', async ({
    request,
    baseURL,
  }) => {
    const health = await request.get('/healthz');
    expect(await health.json()).toEqual({ status: 'ok' });
    const link = await makeLink(baseURL ?? '', SAMPLE);
    const page = await request.get(link.path.split('#')[0] ?? '');
    const csp = page.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*|https?:/);
    expect(page.headers()['cache-control']).toBe('no-store, no-transform');
  });
});

test.describe('a link of several docs', () => {
  const API = { title: 'API', markdown: '# API\n\nBack to the [cart](?doc=0).\n\n- [ ] one\n' };

  async function openBundle(page: Page, baseURL: string, query = '') {
    const link = await makeLink(baseURL, '# Cart\n\nSee the [API](?doc=1).\n', 'Cart', [API]);
    await page.goto(link.path.replace('#', `${query}#`));
    return link;
  }

  test('opens the doc the query names, moves between docs and keeps the key in the address', async ({
    page,
    baseURL,
  }) => {
    const seen = watch(page);
    const link = await openBundle(page, baseURL ?? '');
    await expect(page.locator('h1.title')).toHaveText('Cart');
    await expect(page.locator('nav.bundle li')).toHaveText(['Cart', 'API']);

    await page.getByRole('link', { name: 'API' }).first().click();
    await expect(page.locator('h1.title')).toHaveText('API');
    await expect(page).toHaveURL(new RegExp(`\\?doc=1#${link.key}$`));
    // Back goes to the first doc, forward to the second.
    await page.goBack();
    await expect(page.locator('h1.title')).toHaveText('Cart');
    await page.goForward();
    await expect(page.locator('h1.title')).toHaveText('API');
    // Moving between docs makes no request at all.
    expect(seen.requests.filter((url) => url.includes('/api/v1/shares/'))).toHaveLength(1);
    expect(seen.problems).toEqual([]);
  });

  test('a reload and a copied address open the same doc', async ({ page, baseURL }) => {
    await openBundle(page, baseURL ?? '', '?doc=1');
    await expect(page.locator('h1.title')).toHaveText('API');
    await page.reload();
    await expect(page.locator('h1.title')).toHaveText('API');
    await expect(page.locator('nav.bundle [aria-current="page"]')).toHaveText('API');
  });

  test('a doc the link does not carry opens the first one', async ({ page, baseURL }) => {
    await openBundle(page, baseURL ?? '', '?doc=9');
    await expect(page.locator('h1.title')).toHaveText('Cart');
  });
});

test.describe('a shared list of todos', () => {
  const today = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  };
  const items = () => [
    {
      key: 'aaaaaaaaaaaaaaaa',
      title: 'Send the report',
      due: today(),
      time: '09:30',
      done: false,
      starred: true,
    },
    { key: 'bbbbbbbbbbbbbbbb', title: 'Call the bank', done: false, starred: false },
    { key: 'cccccccccccccccc', title: 'Buy coffee', done: true, starred: false },
  ];

  test('groups the todos, ticks with the keyboard, remembers it and hides what is done', async ({
    page,
    baseURL,
  }) => {
    const seen = watch(page);
    const link = await makeListLink(baseURL ?? '', 'Office', items());
    await page.goto(link.path);
    await expect(page.locator('h1.title')).toHaveText('Office');
    await expect(page.locator('article.list h2')).toHaveText(['Today', 'No date', 'Done']);
    await expect(page.locator('.progress')).toHaveText('1 of 3 done');

    const bank = page.getByRole('checkbox', { name: 'Call the bank' });
    await bank.focus();
    await page.keyboard.press('Space');
    await expect(bank).toHaveAttribute('aria-checked', 'true');

    const hide = page.getByRole('button', { name: 'Hide done' });
    await hide.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('article.list li.task:visible')).toHaveCount(1);
    await expect(page.locator('article.list h2:visible')).toHaveText(['Today']);

    // After a reload the tick is still there; hiding is a choice for this visit only.
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Call the bank' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.locator('article.list li.task:visible')).toHaveCount(3);
    expect(seen.problems).toEqual([]);
  });

  test('fits a narrow window without sideways scrolling', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const link = await makeListLink(baseURL ?? '', 'Office', items());
    await page.goto(link.path);
    await expect(page.locator('h1.title')).toHaveText('Office');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
  });
});
