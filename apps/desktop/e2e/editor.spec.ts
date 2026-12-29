import { expect, test, type Page } from '@playwright/test';

/** Puts a text in the editor; `|` is the cursor, two of them a selection. */
async function set(page: Page, marked: string) {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  const to = last > from ? last - 1 : from;
  const text = marked.replaceAll('|', '');
  await page.evaluate(([t, a, b]) => window.editor?.set(t, a, b), [text, from, to] as const);
}

/** The text, with the cursor drawn as `|`. */
const read = (page: Page) =>
  page.evaluate(() => {
    const text = window.editor?.text() ?? '';
    const at = window.editor?.at() ?? 0;
    return `${text.slice(0, at)}|${text.slice(at)}`;
  });

const BLOCKS = [
  { name: 'Heading 1', mark: '# ', key: 'Meta+Alt+1' },
  { name: 'Heading 2', mark: '## ', key: 'Meta+Alt+2' },
  { name: 'Heading 3', mark: '### ', key: 'Meta+Alt+3' },
  { name: 'Bulleted list', mark: '- ', key: 'Meta+Shift+8' },
  { name: 'Numbered list', mark: '1. ', key: 'Meta+Shift+7' },
  { name: 'Task list', mark: '- [ ] ', key: 'Meta+Shift+9' },
  { name: 'Quote', mark: '> ', key: 'Meta+Alt+q' },
] as const;

test.beforeEach(async ({ page }) => {
  await page.goto('/e2e/page/index.html');
  await page.getByRole('button', { name: 'Ready' }).click();
});

for (const { name, mark, key } of BLOCKS) {
  test(`${name}: what is typed goes behind its mark (KI-068)`, async ({ page }) => {
    // From the / menu, on a line of its own between two others.
    await set(page, 'above\n\n|\n\nbelow');
    await page.keyboard.type('/');
    await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
    await page.keyboard.type('Xy');
    expect(await read(page)).toBe(`above\n\n${mark}Xy|\n\nbelow`);

    // With its keys, on an empty line and before a word. The editor asks the browser which Mac key it has.
    const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
    const mod = mac ? 'Meta' : 'Control';
    for (const [before, after] of [
      ['|', `${mark}X|`],
      ['|word', `${mark}X|word`],
    ] as const) {
      await set(page, before);
      await page.keyboard.press(key.replace('Meta', mod));
      await page.keyboard.type('X');
      expect(await read(page)).toBe(after);
    }
  });
}

test('a block of code: what is typed goes into it', async ({ page }) => {
  await set(page, 'above\n\n|\n\nbelow');
  await page.keyboard.type('/');
  await page.getByRole('option', { name: /^Code block/ }).click();
  await page.keyboard.type('X');
  expect(await read(page)).toBe('above\n\n```\nX|\n```\n\nbelow');

  await set(page, '|one\ntwo|');
  await page.getByRole('button', { name: 'Code', exact: true }).click();
  expect((await read(page)).replace('|', '')).toBe('```\none\ntwo\n```');
});

test('no icon is larger than its line, in the toolbar and in every menu (KI-067)', async ({
  page,
}) => {
  const large = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('svg')].filter((icon) => {
          const { width, height } = icon.getBoundingClientRect();
          return width > 24 || height > 24;
        }).length,
    );
  await set(page, '|');
  await page.keyboard.type('/');
  await expect(page.getByRole('option')).toHaveCount(11);
  expect(await large()).toBe(0);
  // All of them can be reached: the menu is not one choice high.
  const menu = await page.getByRole('listbox').boundingBox();
  const option = await page.getByRole('option').first().boundingBox();
  expect(option?.height).toBeLessThan((menu?.height ?? 0) / 5);
  await page.keyboard.press('Escape');

  await set(page, 'a word| b');
  for (let n = 0; n < 4; n += 1) await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByRole('toolbar')).toHaveCount(2);
  expect(await large()).toBe(0);
  await page
    .getByRole('button', { name: /^Text style/ })
    .first()
    .click();
  expect(await large()).toBe(0);
});
