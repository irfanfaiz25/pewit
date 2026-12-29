import { expect, test, type Locator, type Page } from '@playwright/test';

const open = (page: Page, what: Record<string, string>) =>
  page.goto(`/e2e/page/layout.html?${new URLSearchParams(what).toString()}`);

/** The controls that touch another one, stick out of `inside`, or whose words break into two lines. */
const faults = (inside: Locator) =>
  inside.evaluate((root) => {
    const edge = root.getBoundingClientRect();
    const all = [...root.querySelectorAll('button, input, select, .cm-editor')]
      // What stands in the text belongs to the text.
      .filter((node) => !node.parentElement?.closest('.cm-editor'))
      .map((node) => ({
        name: node.getAttribute('aria-label') ?? (node.textContent || node.className),
        box: node.getBoundingClientRect(),
        text: node.tagName === 'BUTTON' ? (node.textContent ?? '') : '',
      }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    const found: string[] = [];
    all.forEach((a, index) => {
      if (a.box.left < edge.left || a.box.right > edge.right) found.push(`${a.name} sticks out`);
      if (a.text && a.box.height > 32) found.push(`${a.name} breaks`);
      for (const b of all.slice(index + 1)) {
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 0.5 && down > 0.5) found.push(`${a.name} is on ${b.name}`);
      }
    });
    return found;
  });

for (const width of [260, 320, 640]) {
  for (const lang of ['en', 'id']) {
    test(`an open note at ${width} px, ${lang}: nothing touches (KI-064)`, async ({ page }) => {
      await open(page, { show: 'note', width: String(width), lang });
      await page
        .getByRole('button', { name: /Meeting$/ })
        .first()
        .click();
      const note = page.locator('.note-open');
      await expect(note.locator('.cm-editor')).toBeVisible();
      const list = await page.getByRole('list').first().boundingBox();
      const box = await note.boundingBox();
      expect(box?.width).toBeCloseTo(list?.width ?? 0, 0);
      expect(await faults(note)).toEqual([]);
      const done = note.getByRole('button', {
        name: lang === 'id' ? 'Selesai' : 'Done',
        exact: true,
      });
      const [ink, ground] = await done.evaluate((node) => {
        const { color, backgroundColor } = getComputedStyle(node);
        return [color, backgroundColor];
      });
      expect(ink).not.toBe(ground);

      await note
        .getByRole('button', { name: lang === 'id' ? 'Tambah pengingat' : 'Add a reminder' })
        .click();
      expect(await faults(note)).toEqual([]);
    });
  }
}

const TITLES = [
  'Hello',
  'Evening Porch',
  'Kota Ini Tak Sama Tanpamu',
  'Bohemian Rhapsody - Remastered 2011',
  'Umbrella (feat. JAY-Z)',
  'Sebuah Usaha Melupakan',
  'Hati-Hati di Jalan',
  'Monolog (Live at Lokananta Studio, Surakarta)',
  'Evaluasi',
  'Akad',
  'Untuk Perempuan Yang Sedang Di Pelukan',
  'Smells Like Teen Spirit',
  'Do I Wanna Know?',
  '(I Can’t Get No) Satisfaction - Mono Version',
  'Supercalifragilisticexpialidocious (From “Mary Poppins”)',
  'It’s the End of the World as We Know It (And I Feel Fine)',
  '夜に駆ける',
  '残酷な天使のテーゼ (Director’s Edit. Version)',
  'أنت عمري',
  'Several Species of Small Furry Animals Gathered Together in a Cave and Grooving with a Pict and Some More Words Behind It',
];

/** Whether every line of the title is whole, or gets to its end by gliding. */
async function readToTheEnd(page: Page) {
  const title = page.getByTestId('music-title');
  await expect(title).toBeVisible();
  const wrap = title.locator('.music-title-wrap');
  if (await wrap.count()) {
    const cut = await wrap.evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(cut).toBe(false);
  }
  for (const line of await title.locator('.glide-line').all()) {
    const over = await line.evaluate((node) => node.scrollWidth - node.clientWidth);
    if (over <= 1) continue;
    await line.dispatchEvent('pointerover');
    await expect(line).toHaveAttribute('data-gliding', 'true');
    // Halfway through, the end of the text stands inside the line.
    const seen = await line.evaluate((node) => {
      const text = node.firstElementChild as HTMLElement;
      const [run] = text.getAnimations();
      if (!run) return false;
      run.pause();
      run.currentTime = Number(run.effect?.getComputedTiming().duration) / 2;
      const box = node.getBoundingClientRect();
      const words = text.getBoundingClientRect();
      return getComputedStyle(node).direction === 'rtl'
        ? words.left >= box.left - 1
        : words.right <= box.right + 1;
    });
    expect(seen).toBe(true);
  }
}

for (const style of ['aura', 'tape', 'sticker']) {
  test(`${style}: twenty titles can be read to their end on the tab (KI-065)`, async ({ page }) => {
    for (const title of TITLES) {
      await test.step(title, async () => {
        await open(page, { show: 'tab', style, title });
        await readToTheEnd(page);
        // The words stay clear of the buttons.
        const words = await page.getByTestId('music-title').boundingBox();
        const controls = await page.locator('.music-controls').boundingBox();
        if (!words || !controls) throw new Error('nothing is drawn');
        const across =
          Math.min(words.x + words.width, controls.x + controls.width) -
          Math.max(words.x, controls.x);
        const down =
          Math.min(words.y + words.height, controls.y + controls.height) -
          Math.max(words.y, controls.y);
        expect(across > 0 && down > 0).toBe(false);
      });
    }
  });

  test(`${style}: long titles on Home and in the message`, async ({ page }) => {
    for (const title of [TITLES[2], TITLES[17], TITLES[19]] as string[]) {
      for (const [show, width] of [
        ['strip', '600'],
        ['strip', '330'],
        ['message', '400'],
      ] as const) {
        await open(page, { show, style, title, width });
        await readToTheEnd(page);
      }
    }
  });
}

test('a title glides by itself only when its song starts, and never while it may not move', async ({
  page,
}) => {
  const title = TITLES[19] as string;
  const line = page.getByTestId('music-title').locator('.glide-line');
  await open(page, { show: 'strip', title, width: '330', at: '0' });
  await expect(line).toHaveAttribute('data-gliding', 'true');
  const others: Record<string, string>[] = [
    { at: '60000' },
    { at: '0', paused: '1' },
    { at: '0', reduced: '1' },
  ];
  for (const more of others) {
    await open(page, { show: 'strip', title, width: '330', ...more });
    await expect(line).toBeVisible();
    await page.waitForTimeout(150);
    await expect(line).not.toHaveAttribute('data-gliding');
    if (!('paused' in more || 'reduced' in more)) continue;
    await line.dispatchEvent('pointerover');
    await expect(line).not.toHaveAttribute('data-gliding');
  }
});
