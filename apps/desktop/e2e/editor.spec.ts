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
    .getByRole('button', { name: /^Turn into/ })
    .first()
    .click();
  expect(await large()).toBe(0);
});

/** What the keyboard does, step by step: the text and the cursor the prototype of 21C agreed on, after Notion. */
const STEPS: readonly (readonly [
  name: string,
  start: string,
  keys: readonly string[],
  end: string,
])[] = [
  ['the third backtick closes the block', '|\n\nb', ['```', 'a'], '```\na|\n```\n\nb'],
  [
    'a language written first goes to the head',
    '|',
    ['```', 'js', 'Enter', 'a'],
    '```javascript\na|\n```',
  ],
  ['Enter in code keeps the indent', '```\n  a|\n```', ['Enter', 'b'], '```\n  a\n  b|\n```'],
  ['Tab in code is two spaces', '```\n|a\n```', ['Tab'], '```\n  |a\n```'],
  ['Shift+Tab takes them back', '```\n  a|\n```', ['Shift+Tab'], '```\na|\n```'],
  [
    'Enter on the empty last line leaves the code',
    '```\na\n|\n```',
    ['Enter', 'x'],
    '```\na\n```\nx|',
  ],
  ['Down at the end leaves the code', '```\na|\n```', ['ArrowDown', 'x'], '```\na\n```\nx|'],
  ['Up at the start makes room above', '```\n|a\n```', ['ArrowUp', 'x'], 'x|\n```\na\n```'],
  [
    'Down goes over the fence into the code',
    'x|\n```\na\n```',
    ['ArrowDown', 'b'],
    'x\n```\nab|\n```',
  ],
  ['Backspace takes an empty block away', 'x\n\n```\n|\n```', ['Backspace', 'y'], 'x\n\ny|'],
  ['Backspace under a block goes into it', '```\na\n```\n|', ['Backspace', 'b'], '```\nab|\n```'],
  [
    'all of the code, and only the code',
    'x\n\n```\na\nb|\n```',
    ['Mod+a', 'c'],
    'x\n\n```\nc|\n```',
  ],
  ['twice is everything', 'x\n\n```\na|\n```', ['Mod+a', 'Mod+a', 'c'], 'c|'],
  ['Enter makes the next item', '- a|', ['Enter', 'b'], '- a\n- b|'],
  ['the numbers go on', '1. a|\n2. b', ['Enter', 'x'], '1. a\n2. x|\n3. b'],
  ['a task gets a box of its own', '- [x] a|', ['Enter', 'b'], '- [x] a\n- [ ] b|'],
  ['Enter in the middle cuts an item', '- a| b', ['Enter'], '- a\n- |b'],
  ['Tab takes an item in', '- a\n- b|', ['Tab'], '- a\n  - b|'],
  ['with what is under it', '- a\n- b|\n  - c', ['Tab'], '- a\n  - b|\n    - c'],
  ['Shift+Tab takes it out', '- a\n  - b|', ['Shift+Tab'], '- a\n- b|'],
  ['Enter on an empty inner item goes a step out', '- a\n  - |', ['Enter', 'b'], '- a\n- b|'],
  ['Enter on an empty item ends the list', '- a\n- |', ['Enter', 'b'], '- a\n\nb|'],
  ['Backspace makes an item plain', '- |a', ['Backspace'], '|a'],
  ['Backspace makes a heading plain', '## |a', ['Backspace'], '|a'],
  ['Backspace makes a quote plain', '> |a', ['Backspace'], '|a'],
  ['Enter goes on in a quote', '> a|', ['Enter', 'b'], '> a\n> b|'],
  ['Enter on an empty line ends a quote', '> a\n> |', ['Enter', 'b'], '> a\n\nb|'],
  ['Enter behind a heading is plain', '# a|', ['Enter', 'b'], '# a\nb|'],
  ['brackets and a space make a task', '|', ['[]', ' ', 'a'], '- [ ] a|'],
  [
    'a whole list is struck, each item by itself (KI-069)',
    '|- a\n- b|',
    ['Mod+Shift+x', 'ArrowRight'],
    '- ~~a~~\n- ~~b~~|',
  ],
  ['and not any more', '|- a\n- b|', ['Mod+Shift+x', 'Mod+Shift+x', 'ArrowRight'], '- a\n- b|'],
  ['one undo takes it back', '|- a\n- b|', ['Mod+b', 'Mod+z', 'ArrowRight'], '- a\n- b|'],
  ['typing over a struck list leaves no marks', '|- a\n- b|', ['Mod+Shift+x', 'c'], 'c|'],
  ['a block moves down', 'a|\n\nb', ['Alt+Shift+ArrowDown'], 'b\n\na|'],
  ['and up', '- a\n- b|', ['Alt+Shift+ArrowUp'], '- b|\n- a'],
  ['undo takes back only the block that closed itself', 'x\n|', ['```', 'Mod+z'], 'x\n``|'],
];

for (const [name, start, keys, end] of STEPS) {
  test(`writing: ${name}`, async ({ page }) => {
    await set(page, start);
    const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
    for (const key of keys) {
      if (/^(Enter|Backspace|Tab|Arrow|Shift\+|Alt\+|Mod\+)/.test(key)) {
        await page.keyboard.press(key.replace('Mod', mac ? 'Meta' : 'Control'));
      } else await page.keyboard.type(key);
    }
    expect(await read(page)).toBe(end);
  });
}

test('the button strikes a list, shows it as pressed, and the marks are read (KI-069)', async ({
  page,
}) => {
  await set(page, '|- one\n- two|');
  const button = page.getByRole('button', { name: 'Strikethrough', exact: true }).first();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cm-md-strike')).toHaveText([/one/, /two/]);
  await button.click();
  await expect(page.locator('.cm-md-strike')).toHaveCount(0);
});

test('Esc and then Tab leaves the text; Tab alone does not', async ({ page }) => {
  const inText = () =>
    page.evaluate(() => Boolean(document.activeElement?.classList.contains('cm-content')));
  await set(page, 'a|');
  await page.keyboard.press('Tab');
  expect(await inText()).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  expect(await inText()).toBe(false);
});

const DOC = '# Title\n\none\n\ntwo\n\n- a\n  - b\n- c\n\n```js\nlet a = 1\n```\n\nend';
/** The line with this text, on screen. */
const line = (page: Page, text: string) =>
  page.locator('.cm-line').filter({ hasText: new RegExp(`^[\\s•◦]*${text}$`) });
const handle = (page: Page) => page.getByRole('button', { name: /^Block: drag/ });

test('the handle turns, copies, deletes and drags a block', async ({ page }) => {
  await set(page, `${DOC}|`);
  const text = async () => (await read(page)).replace('|', '');
  await line(page, 'one').hover();
  await handle(page).click();
  await page.getByRole('menuitem', { name: 'Turn into' }).click();
  await page.getByRole('menuitem', { name: 'Quote' }).click();
  expect(await text()).toBe(DOC.replace('one', '> one'));

  await line(page, 'two').hover();
  await handle(page).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  expect(await text()).toBe(DOC.replace('one', '> one').replace('two\n\n', ''));

  // `two` goes between the inner and the last item's list, and an item out of its own.
  const drag = async (from: string, to: string, below: boolean) => {
    await line(page, from).hover();
    const box = await handle(page).boundingBox();
    const goal = await line(page, to).boundingBox();
    if (!box || !goal) throw new Error('nothing to drag');
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 12, box.y + 30);
    await page.mouse.move(goal.x + 20, goal.y + (below ? goal.height - 2 : 2), { steps: 4 });
    await expect(page.getByTestId('drop-line')).toBeVisible();
    await page.mouse.up();
    await expect(page.getByTestId('drop-line')).toHaveCount(0);
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  await set(page, `${DOC}|`);
  await drag('two', 'one', false);
  expect(await text()).toBe(DOC.replace('one\n\ntwo', 'two\n\none'));
  await set(page, `${DOC}|`);
  await drag('b', 'c', true);
  expect(await text()).toBe(DOC.replace('  - b\n- c', '- c\n- b'));
  await set(page, `${DOC}|`);
  await drag('let a = 1', 'Title', false);
  expect(await text()).toBe(
    `\`\`\`js\nlet a = 1\n\`\`\`\n\n${DOC.replace('```js\nlet a = 1\n```\n\n', '')}`,
  );
});

test('a page from Notion is pasted as Markdown, in one step', async ({ page }) => {
  const paste = (data: Record<string, string>) =>
    page.evaluate((all) => {
      const clipboardData = new DataTransfer();
      for (const [type, value] of Object.entries(all)) clipboardData.setData(type, value);
      document
        .querySelector('.cm-content')
        ?.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
        );
    }, data);
  const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
  await set(page, 'above\n\n|');
  await paste({
    'text/plain': 'Plan\na\nb\nlet a',
    'text/html':
      '<h2>Plan</h2><ul><li>a<ul><li><b>b</b></li></ul></li></ul><pre><code class="language-js">let a</code></pre><img src="x" onerror="window.bad = 1">',
  });
  expect(await read(page)).toBe('above\n\n## Plan\n\n- a\n  - **b**\n\n```js\nlet a\n```|');
  await page.keyboard.press(mac ? 'Meta+z' : 'Control+z');
  expect(await read(page)).toBe('above\n\n|');
  expect(await page.evaluate(() => 'bad' in window)).toBe(false);

  await set(page, 'see |this| now');
  await paste({ 'text/plain': 'https://x.org/a' });
  expect(await read(page)).toBe('see [this](https://x.org/a)| now');

  // ⇧⌘V: the paste that follows is plain.
  await set(page, '|');
  await page.keyboard.press(mac ? 'Meta+Shift+v' : 'Control+Shift+v');
  await paste({ 'text/plain': 'Plan', 'text/html': '<h2>Plan</h2>' });
  expect(await read(page)).toBe('Plan|');
});

test('a block of code: its head is one low row, and the cursor is never on a fence', async ({
  page,
}) => {
  await set(page, `|${DOC}`);
  const head = await page.locator('.cm-md-code-head').boundingBox();
  const code = await line(page, 'let a = 1').boundingBox();
  expect(head?.height).toBeLessThan(34);
  expect(code?.y).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0) - 3);
  for (let n = 0; n < 40; n += 1) {
    await page.keyboard.press('ArrowRight');
    const [before, after] = (await read(page)).split('|');
    expect(`${before?.split('\n').at(-1)}|${after?.split('\n')[0]}`).not.toMatch(/`/);
  }
  await page.getByLabel('Language of the code').selectOption('rust');
  expect(await read(page)).toContain('```rust\n');
});

test('typing in 5,000 lines takes less than a frame a key', async ({ page }) => {
  const block =
    '## Part\n\nSome **bold** words and a [link](https://x.org).\n\n1. one\n2. two\n   - in\n\n```js\nlet a = 1;\n```\n\n';
  const half = block.repeat(210);
  await set(page, `${half}|\n\n${half}`);
  // Long enough for the text above to be read once.
  await page.waitForTimeout(1500);
  const ms = await page.evaluate(() => {
    const times: number[] = [];
    for (let n = 0; n < 60; n += 1) {
      const start = performance.now();
      window.editor?.type('x');
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[Math.floor(times.length * 0.9)] ?? 0;
  });
  test.info().annotations.push({ type: 'ms a key', description: ms.toFixed(1) });
  expect(ms).toBeLessThan(16);
});
