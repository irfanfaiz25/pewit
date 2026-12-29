import { expect, test, type Locator, type Page } from '@playwright/test';

const open = (page: Page, what: Record<string, string>) =>
  page.goto(`/e2e/page/layout.html?${new URLSearchParams(what).toString()}`);

/** The controls that touch another one, stick out of `inside`, or whose words break into two lines. */
const faults = (inside: Locator) =>
  inside.evaluate((root) => {
    const edge = root.getBoundingClientRect();
    /** Whether one run of words stands on more than one line; a button may well hold two runs. */
    const broken = (button: Element) => {
      const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const words = document.createRange();
        words.selectNodeContents(texts.currentNode);
        const lines = [...words.getClientRects()].filter(({ width }) => width > 1);
        if (lines.some(({ top }) => top > (lines[0]?.bottom ?? top) - 1)) return true;
      }
      return false;
    };
    const all = [...root.querySelectorAll('button, input, select, .cm-editor')]
      // What stands in the text belongs to the text.
      .filter((node) => !node.parentElement?.closest('.cm-editor'))
      .map((node) => ({
        name: node.getAttribute('aria-label') ?? (node.textContent || node.className),
        box: node.getBoundingClientRect(),
        breaks: node.tagName === 'BUTTON' && broken(node),
      }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    const found: string[] = [];
    all.forEach((a, index) => {
      if (a.box.left < edge.left || a.box.right > edge.right) found.push(`${a.name} sticks out`);
      if (a.breaks) found.push(`${a.name} breaks`);
      for (const b of all.slice(index + 1)) {
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 0.5 && down > 0.5) found.push(`${a.name} is on ${b.name}`);
      }
    });
    return found;
  });

test('words that break into two lines are found', async ({ page }) => {
  await open(page, { show: 'card', width: '560', lang: 'en' });
  const place = page.getByTestId('place');
  const save = place.getByRole('button', { name: 'Save', exact: true });
  await save.evaluate((node) => {
    node.textContent = 'Save this';
    node.style.cssText = 'width: 60px; white-space: normal';
  });
  expect(await faults(place)).toContain('Save this breaks');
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

for (const lang of ['en', 'id']) {
  for (const width of [320, 640]) {
    test(`the findings at ${width} px, ${lang}: nothing touches, urgent is first`, async ({
      page,
    }) => {
      await open(page, { show: 'findings', width: String(width), lang });
      const place = page.getByTestId('place');
      await expect(place.getByRole('heading', { name: 'New checkout' })).toBeVisible();
      await expect(place.getByRole('listitem').getByRole('listitem').first()).toContainText(
        lang === 'id' ? 'Mendesak · Dikembalikan' : 'Urgent · Returned',
      );
      expect(await faults(place)).toEqual([]);
    });
  }

  for (const width of [320, 640]) {
    test(`what developers wrote at ${width} px, ${lang}: nothing touches, also while replying`, async ({
      page,
    }, info) => {
      await open(page, { show: 'findings', width: String(width), lang, talk: '1' });
      const place = page.getByTestId('place');
      await expect(place.getByRole('heading', { level: 3 }).first()).toHaveText(
        lang === 'id' ? 'Menunggu jawaban Anda' : 'Waiting for your answer',
      );
      expect(await faults(place)).toEqual([]);
      await place
        .getByRole('button', { name: lang === 'id' ? /^Balas di/ : /^Reply on/ })
        .first()
        .click();
      await page.keyboard.type('Visa '.repeat(75));
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('talk.png') });
    });
  }

  test(`the card of a finding with messages, ${lang}: nothing touches`, async ({ page }, info) => {
    await open(page, { show: 'card', width: '560', lang, talk: '1' });
    const place = page.getByTestId('place');
    await place
      .getByRole('button', { name: lang === 'id' ? 'Balas' : 'Reply', exact: true })
      .click();
    expect(await faults(place)).toEqual([]);
    const box = async (one: Locator) => (await one.boundingBox()) ?? { y: 0, height: 0 };
    const window = await box(place);
    const save = await box(
      place.getByRole('button', { name: lang === 'id' ? 'Simpan' : 'Save', exact: true }),
    );
    expect(save.y + save.height).toBeLessThanOrEqual(window.y + window.height - 14);
    await page.screenshot({ path: info.outputPath('card.png') });
  });

  test(`the card with several pictures, ${lang}: nothing touches, and a drag moves one`, async ({
    page,
  }, info) => {
    const id = lang === 'id';
    const name = (at: number, of: number) =>
      id ? `Gambar ${at} dari ${of}` : `Picture ${at} of ${of}`;
    const place = page.getByTestId('place');
    const thumb = (at: number, of: number) =>
      place.getByRole('button', { name: name(at, of), exact: true });
    for (const count of [1, 6, 4]) {
      await open(page, { show: 'card', width: '560', lang, pictures: String(count) });
      await expect(place.locator('.mark-canvas image')).toBeVisible();
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath(`card-${count}.png`) });
    }
    // The pictures are where the window has room for them, all in one row.
    const tops = await place
      .locator('.strip-picture, .strip-add')
      .evaluateAll((all) => [
        ...new Set(all.map((one) => Math.round(one.getBoundingClientRect().top))),
      ]);
    expect(tops).toHaveLength(1);

    await thumb(4, 4).dragTo(thumb(1, 4));
    await thumb(2, 4).click();
    await place.getByRole('button', { name: id ? 'Blok, menutup' : 'Cover, hides' }).click();
    const canvas = (await place.locator('.mark-canvas').boundingBox()) ?? { x: 0, y: 0 };
    await page.mouse.move(canvas.x + 60, canvas.y + 60);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 200, canvas.y + 120, { steps: 4 });
    await page.mouse.up();
    await expect(place.locator('.mark')).toHaveCount(1);
    // The keys go on from a click, and letters go to the sentence.
    await thumb(3, 4).click();
    await page.keyboard.press('ArrowRight');
    await expect(thumb(4, 4)).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(place.getByText(id ? 'Gambar 4 dihapus.' : 'Picture 4 removed.')).toBeVisible();
    expect(await faults(place)).toEqual([]);
    await page.screenshot({ path: info.outputPath('card-removed.png') });

    await thumb(3, 3).click();
    await page.keyboard.type('Paying fails');
    await expect(place.getByRole('textbox').first()).toHaveValue('Paying fails');
    await page.keyboard.press('Enter');
    await expect(place.getByText(id ? /gambar 3 tanpa blok/ : /picture 3 without/)).toBeVisible();
    expect(await faults(place)).toEqual([]);
    await page.screenshot({ path: info.outputPath('card-uncovered.png') });
    const saved = await page.evaluate(
      () => (window as { saved?: { pictures: { id: string; marks: unknown[] }[] } }).saved,
    );
    expect(saved?.pictures.map((one) => [one.id, one.marks.length])).toEqual([
      ['p4', 0],
      ['p1', 1],
      ['p2', 0],
    ]);
  });

  for (const width of [320, 640]) {
    test(`checking a finding with several pictures at ${width} px, ${lang}: nothing touches`, async ({
      page,
    }, info) => {
      const id = lang === 'id';
      await open(page, { show: 'findings', width: String(width), lang, pictures: '4' });
      const place = page.getByTestId('place');
      await place.getByRole('button', { name: id ? /^Siap dicek,/ : /^Ready to check,/ }).click();
      await place.getByRole('button', { name: id ? 'Cek 1 temuan' : 'Check 1 finding' }).click();
      await place.getByRole('button', { name: id ? 'Gambar 4 dari 4' : 'Picture 4 of 4' }).click();
      await place
        .getByRole('button', { name: id ? 'Ambil lagi gambar 4' : 'Take picture 4 again' })
        .click();
      await expect(place.locator('.strip-new')).toBeVisible();
      await expect(place.locator('figure img')).toHaveCount(2);
      // All of each picture is seen.
      const cut = await place.locator('figure img').evaluateAll((all) =>
        all.map((one) => {
          const frame = one.parentElement?.getBoundingClientRect().height ?? 0;
          return Math.round(one.getBoundingClientRect().height - frame);
        }),
      );
      expect(cut).toEqual([0, 0]);
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('check.png') });
    });
  }

  test(`the card of a finding, ${lang}: nothing touches, and ⌘U makes it urgent`, async ({
    page,
  }) => {
    await open(page, { show: 'card', width: '560', lang });
    const urgent = page.getByRole('switch', { name: lang === 'id' ? 'Mendesak' : 'Urgent' });
    await expect(page.getByRole('textbox').first()).toBeFocused();
    await page.keyboard.press('Meta+u');
    await expect(urgent).toBeChecked();
    expect(await faults(page.getByTestId('place'))).toEqual([]);
  });
}
