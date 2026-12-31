import type { Page } from '@playwright/test';
import { expect, makeFindingsLink, pngOf, test } from './link';

// The developer's page of a list of findings (19G) in two real browsers, against the real Worker: what jsdom cannot show is
// whether the policy lets the pictures in, the keyboard, printing, layout, and two people on one link.

const SHOT = 'EBESExQVFhcYGRobHB0eHw';
const FAKE = 'AAAAAAAAAAAAAAAAAAAAAA';
const HOSTILE = '<img src=x onerror=alert(1)><script>alert(2)</script>';
const finding = (letter: string, over: object = {}) => ({
  ...{ key: letter.repeat(16), kind: 'issue', title: `Finding ${letter}`, project: 'Shop' },
  ...{ foundAt: 1797400000000, state: 'open', round: 1 },
  ...over,
});
const picture = (file: string) => ({ picture: { file, width: 400, height: 200 } });

function watch(page: Page) {
  const seen = { requests: [] as string[], problems: [] as string[] };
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
const card = (page: Page, letter: string) => page.locator(`[data-key="${letter.repeat(16)}"]`);

test('shows a decrypted picture and hostile words as words, and asks nobody else', async ({
  page,
  baseURL,
}) => {
  const seen = watch(page);
  const link = await makeFindingsLink(
    baseURL ?? '',
    'Shop',
    [
      finding('a', picture(SHOT)),
      finding('b', {
        ...picture(FAKE),
        ...{ title: HOSTILE, note: HOSTILE, project: HOSTILE, address: 'javascript:alert(3)' },
        round: 2,
      }),
    ],
    {
      [SHOT]: await pngOf(page, 400, 200),
      [FAKE]: new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(4)"/>',
      ),
    },
  );
  await page.goto(link.path);
  const image = card(page, 'a').getByRole('img', { name: 'Picture of “Finding a”' });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(400);
  expect(await image.getAttribute('src')).toMatch(/^blob:/);
  await expect(card(page, 'b').locator('h2')).toHaveText(HOSTILE);
  await expect(card(page, 'b')).toContainText('The picture could not be opened.');
  await expect(card(page, 'b').locator('a, script, img')).toHaveCount(0);

  const origin = new URL(baseURL ?? '').origin;
  expect(
    seen.requests.filter((url) => !url.startsWith(origin) && !url.startsWith(`blob:${origin}`)),
  ).toEqual([]);
  const key = link.path.split('#')[1] ?? '-';
  expect(seen.requests.filter((url) => url.split('#')[0]?.includes(key))).toEqual([]);
  expect(seen.problems).toEqual([]);
});

test('marks with the keyboard only, keeps the name, and another developer sees it', async ({
  page,
  baseURL,
  browser,
}) => {
  const seen = watch(page);
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a'), finding('b')]);
  await page.goto(link.path);
  await page.getByRole('button', { name: 'Mark as fixed: Finding a' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.keyboard.type('Dina 🛠');
  await page.keyboard.press('Enter');
  await expect(card(page, 'a').locator('.state')).toHaveText('Fixed by Dina 🛠');
  await expect(page.getByRole('button', { name: 'Undo, not fixed: Finding a' })).toBeFocused();
  await expect(page.locator('.tally')).toHaveText('1 of 2 fixed or done');

  const other = await browser.newPage();
  await other.goto(`${baseURL}${link.path}`);
  await expect(card(other, 'a').locator('.state')).toHaveText('Fixed by Dina 🛠');
  await other.getByRole('button', { name: 'Undo, not fixed: Finding a' }).click();
  await other.getByLabel('Your name').fill('Budi');
  await other.keyboard.press('Enter');
  await expect(card(other, 'a').locator('.state')).toHaveText('Not done');
  await other.close();

  // This page still shows the older answer; taking it back meets the other one, and says so.
  await page.keyboard.press('Enter');
  await expect(card(page, 'a').locator('.note')).toHaveText('This was already taken back.');
  await expect(card(page, 'a').locator('.state')).toHaveText('Not done');

  await page.reload();
  await page.getByRole('button', { name: 'Mark as fixed: Finding b' }).click();
  await expect(card(page, 'b').locator('.state')).toHaveText('Fixed by Dina 🛠');
  // A conflict is a normal answer here, though browsers write each 409 to the console.
  expect(seen.problems.filter((text) => !text.includes('409'))).toEqual([]);
});

test('an answer that Pewit read does not undo what the tester did after it', async ({
  page,
  baseURL,
}) => {
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a')]);
  await page.addInitScript(() => localStorage.setItem('pewit.share.name', 'Dina'));
  await page.goto(link.path);
  await page.getByRole('button', { name: /^Mark as fixed/ }).click();
  await expect(card(page, 'a').locator('.state')).toHaveText('Fixed by Dina');
  const answers = await fetch(`${baseURL}/api/v1/shares/${link.id}/marks`);
  const { marks } = (await answers.json()) as { marks: { rev: string }[] };

  // Pewit read it, and the tester opened the finding again by hand: still the same round.
  await link.update([finding('a', { seen: marks[0]?.rev })]);
  await page.reload();
  await expect(card(page, 'a').locator('.state')).toHaveText('Not done');
  await page.getByRole('button', { name: /^Mark as fixed/ }).click();
  await expect(card(page, 'a').locator('.state')).toHaveText('Fixed by Dina');
});

test('says so without a connection, and saves on the next try', async ({
  page,
  baseURL,
  context,
}) => {
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a')]);
  await page.addInitScript(() => localStorage.setItem('pewit.share.name', 'Dina'));
  await page.goto(link.path);
  await expect(card(page, 'a')).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: /^Mark as fixed/ }).click();
  await expect(card(page, 'a').locator('.note')).toContainText('No connection');
  await expect(card(page, 'a').locator('.state')).toHaveText('Not done');
  await context.setOffline(false);
  await page.getByRole('button', { name: /^Mark as fixed/ }).click();
  await expect(card(page, 'a').locator('.state')).toHaveText('Fixed by Dina');
});

test('stops when answers are turned off and when the link ends', async ({ page, baseURL }) => {
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a'), finding('b')]);
  await page.addInitScript(() => localStorage.setItem('pewit.share.name', 'Dina'));
  await page.goto(link.path);
  await expect(card(page, 'a')).toBeVisible();
  await link.update([finding('a'), finding('b')], false);
  await page.getByRole('button', { name: 'Mark as fixed: Finding a' }).click();
  await expect(page.locator('.trouble')).toContainText('does not take answers');
  await expect(page.locator('.actions button')).toHaveCount(0);

  await link.update([finding('a')]);
  await page.reload();
  await expect(card(page, 'a')).toBeVisible();
  await link.remove();
  await page.getByRole('button', { name: 'Mark as fixed: Finding a' }).click();
  await expect(page.locator('.trouble')).toContainText('no longer active');
  await page.reload();
  await expect(page.locator('.notice h1')).toHaveText('This link is no longer active');
});

test('has every picture ready before it prints, also the ones far down', async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
      const images = [...document.querySelectorAll('img')];
      document.body.dataset['printed'] = String(
        images.filter((one) => one.naturalWidth > 0).length,
      );
      document.body.dataset['address'] = location.href;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const shot = await pngOf(page, 400, 200);
  const files = Array.from(
    { length: 12 },
    (_, index) => `${'ABCDEFGHIJKL'[index]}${'A'.repeat(21)}`,
  );
  const link = await makeFindingsLink(
    baseURL ?? '',
    'Shop',
    files.map((file, index) => ({
      ...finding('a', picture(file)),
      key: index.toString(16).padStart(16, '0'),
    })),
    Object.fromEntries(files.map((file) => [file, shot])),
  );
  await page.goto(link.path);
  await expect(page.locator('li.finding')).toHaveCount(12);
  // Not all were fetched for the screen.
  await page.waitForTimeout(300);
  expect(await page.locator('figure.ready').count()).toBeLessThan(12);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('button', { name: /^PDF/ }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', '12');
  expect(await page.locator('body').getAttribute('data-address')).not.toContain('#');

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.filters')).toBeHidden();
  await expect(page.locator('.actions').first()).toBeHidden();
  await expect(page.locator('figure img').first()).toBeVisible();
});

const steps = (files: string[]) => {
  const [first, ...more] = files.map((file, at) => ({
    ...{ file, width: 800 - at * 100, height: 450 },
  }));
  return { picture: first, more };
};
for (const [width, colorScheme] of [
  [320, 'dark'],
  [390, 'light'],
  [1280, 'light'],
] as const)
  test(`shows the steps of a finding at ${width} points, ${colorScheme}, and prints all of them`, async ({
    page,
    baseURL,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    const files = Array.from({ length: 6 }, (_, at) => `${'ABCDEF'[at]}${'A'.repeat(21)}`);
    const shots = await Promise.all(files.map((_, at) => pngOf(page, 800 - at * 100, 450)));
    const seen = watch(page);
    const link = await makeFindingsLink(
      baseURL ?? '',
      'Shop',
      [finding('a', steps(files)), finding('b', steps(files.slice(0, 1)))],
      Object.fromEntries(files.map((file, at) => [file, shots[at] ?? new Uint8Array()])),
    );
    await page.goto(link.path);
    const one = card(page, 'a');
    await expect(one.locator('.strip img')).toHaveCount(6);
    await expect(one.locator('figure:visible')).toHaveCount(1);
    await expect(card(page, 'b').locator('.strip, .turn')).toHaveCount(0);
    // By mouse, and by keyboard with the focus on what is shown.
    await one.getByRole('button', { name: 'Previous picture' }).click();
    await expect(one.locator('.turn')).toContainText('6 of 6');
    await one.getByRole('button', { name: 'Picture 2 of 6', exact: true }).click();
    await page.keyboard.press('ArrowRight');
    await expect(one.getByRole('button', { name: 'Picture 3 of 6', exact: true })).toBeFocused();
    await expect(one.getByRole('img', { name: 'Picture 3 of 6, Finding a' })).toBeVisible();
    // Another state is no reason to lose the place.
    await one.getByRole('button', { name: /^Mark as fixed/ }).click();
    await page.getByLabel('Your name').fill('Dina');
    await page.keyboard.press('Enter');
    await expect(one.locator('.state')).toHaveText('Fixed by Dina');
    await expect(one.locator('.turn')).toContainText('3 of 6');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // Before the first screenshot, which puts a style of its own in the page.
    expect(seen.problems).toEqual([]);
    await page.screenshot({ path: info.outputPath('steps.png'), fullPage: true });

    await page.emulateMedia({ media: 'print' });
    await expect(one.locator('figure img:visible')).toHaveCount(6);
    await expect(one.locator('.strip')).toBeHidden();
    await expect(one.locator('.turn')).toBeHidden();
    await expect(one.getByText('4 of 6')).toBeVisible();
    await page.screenshot({ path: info.outputPath('steps-print.png'), fullPage: true });
  });

for (const width of [320, 390, 1280])
  test(`fits a window of ${width} points, also with long words and a name form`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const link = await makeFindingsLink(baseURL ?? '', 'Checkout '.repeat(8), [
      finding('a', {
        title: 'x'.repeat(200),
        address: `https://shop.test/${'path/'.repeat(40)}`,
        project: 'A project with a name that goes on',
        ...{ state: 'fixed', by: 'Somebody with quite a long name indeed' },
      }),
      finding('b'),
    ]);
    await page.goto(link.path);
    await page.getByRole('button', { name: 'Mark as fixed: Finding b' }).click();
    await expect(page.getByLabel('Your name')).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`has stronger words and lines with Increase Contrast, in ${colorScheme}`, async ({
    page,
    baseURL,
  }) => {
    await page.emulateMedia({ contrast: 'more', colorScheme });
    const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a')]);
    await page.goto(link.path);
    const colours = () =>
      card(page, 'a').evaluate((node) => {
        const words = getComputedStyle(node.querySelector('h2') ?? node).color;
        const small = getComputedStyle(node.querySelector('.meta, .top, p') ?? node).color;
        return { small: small === words, line: getComputedStyle(node).borderTopColor === words };
      });
    await expect(card(page, 'a')).toBeVisible();
    expect(await colours()).toEqual({ small: true, line: true });
    // Also when the reader chose the theme on the page.
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    expect(await colours()).toEqual({ small: true, line: true });
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`says what is urgent, readable in ${colorScheme}, and only while it is not done`, async ({
    page,
    baseURL,
  }) => {
    await page.emulateMedia({ colorScheme });
    const link = await makeFindingsLink(baseURL ?? '', 'Shop', [
      finding('a', { urgent: true }),
      finding('b'),
      finding('c', { urgent: true, state: 'done' }),
    ]);
    await page.goto(link.path);
    await expect(card(page, 'a').locator('.urgent')).toHaveText('Urgent');
    await expect(page.locator('.urgent')).toHaveCount(1);
    const contrast = await card(page, 'a').evaluate((node) => {
      const light = (colour: string) =>
        (colour.match(/[\d.]+/g) ?? [])
          .slice(0, 3)
          .map((part) => Number(part) / 255)
          .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
          .reduce((sum, part, index) => sum + part * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0);
      const word = node.querySelector('.urgent') ?? node;
      const pair = [getComputedStyle(word).color, getComputedStyle(node).backgroundColor];
      const [low = 0, high = 0] = pair.map(light).sort((a, b) => a - b);
      return (high + 0.05) / (low + 0.05);
    });
    expect(contrast).toBeGreaterThan(4.5);
  });

const TALK = [
  {
    ...{ id: 'MDEyMzQ1Njc4OTo7PD0-Pw', from: 'developer', kind: 'question', by: 'Raka' },
    ...{ text: 'Which card?\n\nVisa works here.', at: 1797400000000 },
  },
  { from: 'tester', kind: 'reply', text: 'Mastercard. Visa does work.', at: 1797400600000 },
];

test('asks with the keyboard, keeps the text over a reload, and another developer has to wait', async ({
  page,
  baseURL,
  browser,
}) => {
  const seen = watch(page);
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a')], {}, true);
  await page.goto(link.path);
  await page.getByRole('button', { name: 'Ask: Finding a' }).focus();
  await page.keyboard.press('Enter');
  const field = page.getByLabel('What do you want to ask?');
  await expect(field).toBeFocused();
  await page.keyboard.type('Which');
  await page.reload();
  await expect(card(page, 'a').locator('.hint')).toContainText('not sent yet');
  await page.getByRole('button', { name: 'Ask: Finding a' }).click();
  await expect(field).toHaveValue('Which');
  await page.keyboard.type(' card?');

  // Another developer is on the page with a text of their own.
  const other = await browser.newPage();
  await other.goto(`${baseURL}${link.path}`);
  await other.getByRole('button', { name: /^It’s meant to be like this/ }).click();
  await other.getByLabel('Why is it meant to be like this?').fill('By design');
  await other.getByLabel('Your name').fill('Budi');

  await page.getByLabel('Your name').fill('Dina');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(card(page, 'a').locator('.talk li')).toHaveText(['Dina asksWhich card?']);
  await expect(card(page, 'a').locator('.hint')).toContainText('Sent.');
  await expect(card(page, 'a').locator('.state')).toHaveText('Not done');

  await other.getByRole('button', { name: 'Send' }).click();
  await expect(card(other, 'a').locator('.note')).toContainText('Somebody else just wrote too');
  await expect(card(other, 'a').locator('textarea')).toHaveValue('By design');
  await expect(card(other, 'a').locator('.talk li')).toHaveText(['Dina asksWhich card?']);

  // Pewit reads it and the tester replies: both see it once, and the other text can go.
  const answers = await fetch(`${baseURL}/api/v1/shares/${link.id}/marks`);
  const { marks } = (await answers.json()) as { marks: { rev: string }[] };
  await link.update([finding('a', { seen: marks[0]?.rev, talk: TALK })]);
  await page.reload();
  await expect(card(page, 'a').locator('.talk li')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Ask: Finding a' })).toBeVisible();
  await other.reload();
  await other.getByRole('button', { name: /^It’s meant to be like this/ }).click();
  await other.getByRole('button', { name: 'Send' }).click();
  await expect(card(other, 'a').locator('.talk li')).toHaveCount(3);
  await other.close();
  expect(seen.problems).toEqual([]);
});

test('sends a text that had no connection, once', async ({ page, baseURL, context }) => {
  const link = await makeFindingsLink(baseURL ?? '', 'Shop', [finding('a')], {}, true);
  await page.addInitScript(() => localStorage.setItem('pewit.share.name', 'Dina'));
  await page.goto(link.path);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await page.keyboard.type('Still there?');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(card(page, 'a').locator('.note')).toContainText('No connection');
  await expect(card(page, 'a').locator('textarea')).toHaveValue('Still there?');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(card(page, 'a').locator('.talk li')).toHaveText(['Dina asksStill there?']);
});

for (const colorScheme of ['light', 'dark'] as const)
  for (const width of [320, 900])
    test(`messages and the form fit ${width} points, in ${colorScheme}`, async ({
      page,
      baseURL,
    }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      const long = { ...TALK[0], by: 'n'.repeat(60), kind: 'intended', text: 'x'.repeat(300) };
      const link = await makeFindingsLink(
        baseURL ?? '',
        'Shop',
        [finding('a', { talk: [...TALK, long] }), finding('b'), finding('c', { talk: TALK })],
        {},
        true,
      );
      await page.goto(link.path);
      await page.getByRole('button', { name: 'Ask: Finding a' }).click();
      await page.keyboard.type('Why '.repeat(97));
      await expect(card(page, 'a').locator('.left')).toHaveText('13 left');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath('messages.png'), fullPage: true });
    });

for (const width of [390, 1280]) {
  test(`a picture of a phone and a list of what it should be can be read at ${width} points`, async ({
    page,
    baseURL,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const expected = '1. Pay\n2. See the total\n\n# With tax\n5. Done';
    const link = await makeFindingsLink(
      baseURL ?? '',
      'Shop',
      [finding('a', { expected, picture: { file: SHOT, width: 1179, height: 2556 } })],
      { [SHOT]: await pngOf(page, 1179, 2556) },
    );
    await page.goto(link.path);
    const image = card(page, 'a').getByRole('img');
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBe(1179);
    const box = (await image.boundingBox()) ?? { width: 0, height: 0 };
    expect(box.width).toBeGreaterThan(300);
    // Its own proportions, and all of it in the window.
    expect(box.height / box.width).toBeCloseTo(2556 / 1179, 1);
    expect(box.height).toBeLessThanOrEqual(900);
    // The word before it, and each line on its own.
    const words = card(page, 'a').locator('.said');
    expect((await words.innerText()).split('\n')).toEqual(['Expected', ...expected.split('\n')]);
    await page.screenshot({ path: info.outputPath('tall.png'), fullPage: true });
  });
}

for (const { width, height, colorScheme, language } of [
  { width: 1280, height: 800, colorScheme: 'light', language: 'en-US' },
  { width: 390, height: 780, colorScheme: 'dark', language: 'id-ID' },
] as const) {
  test(`looks closely at the pictures of a finding at ${width} points, in ${language}`, async ({
    browser,
    baseURL,
  }, info) => {
    const context = await browser.newContext({
      ...{ baseURL, colorScheme, locale: language, viewport: { width, height } },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const seen = watch(page);
    const two = {
      ...picture(SHOT),
      more: [{ file: FAKE, width: 1000, height: 2000 }],
    };
    const link = await makeFindingsLink(
      baseURL ?? '',
      'Shop',
      [finding('b'), finding('a', { ...two, title: `Long ${'word '.repeat(30)}` })],
      { [SHOT]: await pngOf(page, 2560, 1440), [FAKE]: await pngOf(page, 1000, 2000) },
    );
    await page.goto(link.path);
    const address = page.url();
    const first = card(page, 'a').locator('.step.now .shot.ready img');
    await first.click();
    const dialog = page.getByRole('dialog');
    const status = dialog.getByRole('status');
    const image = dialog.getByRole('img');
    await expect(dialog.locator('.stage')).toHaveClass(/ready/);
    await expect(dialog).toHaveAccessibleName(/^2\. Long word/);

    // All of it is in view, under the bar, and the page keeps its address: it holds the key.
    const box = await image.boundingBox();
    const stage = await dialog.locator('.stage').boundingBox();
    if (!box || !stage) throw new Error('not shown');
    expect(box.x).toBeGreaterThanOrEqual(stage.x - 1);
    expect(box.y).toBeGreaterThanOrEqual(stage.y - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
    expect(stage.height).toBeGreaterThan(height * 0.7);
    expect(page.url()).toBe(address);
    for (const button of await dialog.getByRole('button').all()) {
      const at = await button.boundingBox();
      expect(at && at.x >= 0 && at.x + at.width <= width).toBe(true);
    }
    // Before the first screenshot, which puts a style of its own in the page.
    expect(seen.problems).toEqual([]);
    await page.screenshot({ path: info.outputPath('fit.png') });

    // At 100% each pixel of the picture is one of the page, and what was under the pointer is still there.
    const from = { x: stage.x + stage.width * 0.3, y: stage.y + stage.height / 2 };
    const part = (from.x - box.x) / box.width;
    await page.mouse.dblclick(from.x, from.y);
    await expect(status).toHaveText(
      language === 'en-US' ? 'Picture 1 of 2, 100%' : 'Gambar 1 dari 2, 100%',
    );
    const large = await image.boundingBox();
    if (!large) throw new Error('not shown');
    expect(large.width).toBeCloseTo(2560, 0);
    expect(Math.abs((from.x - large.x) / large.width - part)).toBeLessThan(0.01);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 50, from.y, { steps: 3 });
    await page.mouse.up();
    expect((await image.boundingBox())?.x).toBeCloseTo(large.x - 50, 0);
    await page.screenshot({ path: info.outputPath('large.png') });

    // The keys: another picture starts with all of it, and Esc closes only this and gives the focus back.
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText(/2 (of|dari) 2, \d\d%/);
    await expect.poll(async () => (await image.boundingBox())?.height).toBeLessThanOrEqual(height);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(card(page, 'a').locator('.step.now .look')).toBeFocused();
    await expect(card(page, 'a').locator('.strip [aria-current]')).toHaveText('2');
    expect(page.url()).toBe(address);

    // The keyboard opens it, and Back closes it and stays on the page.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    expect(page.url()).toBe(address);
    await expect(card(page, 'a')).toBeVisible();
    expect(seen.problems.filter((one) => !one.includes('stylesheet'))).toEqual([]);
    await context.close();
  });
}
