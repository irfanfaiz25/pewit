import { readFileSync } from 'node:fs';
import process from 'node:process';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Mark } from '@/lib/ipc/findings';

/** What the card and the drawn file must both answer (D-189). */
const cases = JSON.parse(
  readFileSync(new URL('../src/features/findings/card/pins.cases.json', import.meta.url), 'utf8'),
) as {
  picture: number[];
  mark: Mark;
  widths: number[];
  box: number[];
  lines: [string, number, number][];
}[];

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
    const all = [...root.querySelectorAll('button, input, textarea, select, .cm-editor')]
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

const rect = async (one: Locator) =>
  (await one.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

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

  for (const width of [320, 640]) {
    test(`testing at ${width} px, ${lang}: nothing touches, and the keyboard starts it`, async ({
      page,
    }, info) => {
      const say = (en: string, id: string) => (lang === 'id' ? id : en);
      const place = page.getByTestId('place');
      const what = { show: 'findings', width: String(width), lang };
      await open(page, what);
      await place.getByRole('button', { name: say('Start testing', 'Mulai menguji') }).focus();
      await page.keyboard.press('Enter');
      const go = place.getByRole('button', { name: say('Start', 'Mulai'), exact: true });
      await expect(go).toBeFocused();
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('start.png') });
      await page.keyboard.press('Enter');
      await expect(
        place.getByText(say('Testing New checkout', 'Menguji New checkout')),
      ).toBeVisible();

      await open(page, { ...what, testing: 'on' });
      await expect(place.getByText(/New checkout, 12/)).toBeVisible();
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('on.png') });

      await open(page, { ...what, testing: 'over' });
      await expect(
        place.getByText(say('12 findings, 2 urgent, 3 drafts', '12 temuan, 2 mendesak, 3 draf')),
      ).toBeVisible();
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('over.png') });
    });
  }

  test(`the card while testing, ${lang}: nothing touches`, async ({ page }, info) => {
    await open(page, { show: 'card', width: '560', lang, testing: 'on' });
    const place = page.getByTestId('place');
    await expect(place.getByRole('button', { name: /New checkout, 12\. / })).toBeVisible();
    expect(await faults(place)).toEqual([]);
    await page.screenshot({ path: info.outputPath('card.png') });
  });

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

  for (const shape of [
    { width: '560' } as Record<string, string>,
    { width: '560', pictures: '6' },
    { width: '676', wide: '1179', high: '2556' },
  ]) {
    const name = `${shape.width} px with ${shape.pictures ?? '1'}`;
    test(`a recording on the card, ${name}, ${lang}: it plays, is cut, and nothing touches (D-214)`, async ({
      page,
    }, info) => {
      const id = lang === 'id';
      const place = page.getByTestId('place');
      const button = (words: string) => place.getByRole('button', { name: words, exact: true });
      const fits = async () => {
        expect(await faults(place)).toEqual([]);
        const [box, save] = [
          await rect(place.locator('.finding-card')),
          await rect(button(id ? 'Simpan' : 'Save')),
        ];
        expect(save.y + save.height).toBeLessThanOrEqual(box.y + box.height - 14);
        const cut = await place
          .locator('.finding-card .truncate')
          .evaluateAll((all) => all.filter((node) => node.scrollWidth > node.clientWidth).length);
        expect(cut).toBe(0);
      };
      await open(page, { show: 'card', lang, pictures: '1', recording: '1', ...shape });
      const play = button(id ? 'Putar rekaman' : 'Play the recording');
      const end = place.getByRole('slider', { name: id ? 'Akhir rekaman' : 'Where it ends' });
      await expect(end).toBeVisible();
      const warning = place.locator('.recording-panel p').last();
      expect(await warning.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0);
      await fits();
      const video = place.locator('video');
      await expect
        .poll(() => video.evaluate((one: HTMLVideoElement) => one.readyState))
        .toBeGreaterThan(1);
      // Its pictures stand in the track.
      const last = () =>
        place.locator('.recording-track canvas').evaluate((node: HTMLCanvasElement) => {
          const pen = node.getContext('2d');
          return pen?.getImageData(node.width - 8, node.height / 2, 1, 1).data[3];
        });
      await expect.poll(last).toBe(255);
      await page.screenshot({ path: info.outputPath('review.png') });

      const track = await rect(place.locator('.recording-track'));
      const y = track.y + track.height / 2;
      await page.mouse.move(track.x + track.width - 6, y);
      await page.mouse.down();
      await page.mouse.move(track.x + track.width / 4, y, { steps: 4 });
      await page.mouse.up();
      const at = Number(await end.getAttribute('aria-valuenow'));
      expect(Math.abs(at - 2000)).toBeLessThan(40);
      await play.click();
      await expect(button(id ? 'Jeda rekaman' : 'Pause the recording')).toBeVisible();
      // It stops where it is cut, and is back at its start.
      await expect(play).toBeVisible({ timeout: 6000 });
      const now = await video.evaluate((one: HTMLVideoElement) => one.currentTime);
      expect(now).toBeLessThan(0.1);
      await fits();
      await page.screenshot({ path: info.outputPath('cut.png') });

      await button(id ? 'Buang rekaman' : 'Discard the recording').click();
      await fits();
      await page.screenshot({ path: info.outputPath('discard.png') });
      await button(id ? 'Batal' : 'Cancel').click();
      await button(id ? 'Tandai gambar pertama' : 'Mark first picture').click();
      await expect(place.locator('.mark-canvas image')).toBeVisible();
      expect(await page.evaluate(() => (window as { cut?: unknown }).cut)).toEqual({
        fromMs: 0,
        toMs: at,
      });
      await fits();
      await page.screenshot({ path: info.outputPath('picture.png') });
      await button(id ? 'Hapus rekaman' : 'Remove recording').click();
      await fits();
    });
  }

  test(`the notch, the bar and the area while recording, ${lang}: nothing touches or is cut (D-214)`, async ({
    page,
  }, info) => {
    const place = page.getByTestId('place');
    const whole = async (inside = place) => {
      expect(await faults(inside)).toEqual([]);
      const cut = await place
        .locator('.truncate')
        .evaluateAll((all) => all.filter((node) => node.scrollWidth > node.clientWidth).length);
      expect(cut).toBe(0);
    };
    const stop = place.getByRole('button', {
      name: lang === 'id' ? 'Berhenti merekam' : 'Stop recording',
    });
    // The narrowest notch a Mac has, and the wings beside it are always as wide.
    for (const more of [{}, { finishing: '1' }] as Record<string, string>[]) {
      await open(page, { show: 'record-notch', width: '420', lang, ...more });
      await expect(stop).toHaveCount(more['finishing'] ? 0 : 1);
      await whole();
      await page.screenshot({ path: info.outputPath(`notch${more['finishing'] ?? ''}.png`) });
    }
    await open(page, { show: 'record-bar', width: '280', lang });
    await expect(stop).toBeEnabled();
    await whole();
    await page.screenshot({ path: info.outputPath('bar.png') });

    await page.setViewportSize({ width: 1200, height: 700 });
    await open(page, { show: 'record-area', lang });
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
    await page.mouse.move(300, 300);
    await expect(place.locator('[data-window]')).toHaveCount(1);
    await whole(place.locator('.record-choose'));
    await shot('area-window');
    // Drawn inside the window in front: a new area, not a move.
    await page.mouse.move(200, 120);
    await page.mouse.down();
    await page.mouse.move(840, 480, { steps: 4 });
    await expect(place.locator('.record-size')).toHaveText('640 × 360');
    await shot('area-drawing');
    await page.mouse.up();
    await expect(place.getByRole('status')).toHaveText('640 × 360');
    await whole(place.locator('.record-choose'));
    await shot('area');
    // The corner, then the middle of it.
    for (const [x, y, toX, toY] of [
      [840, 480, 740, 420],
      [400, 300, 420, 330],
    ] as const) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(toX, toY, { steps: 3 });
      await page.mouse.up();
    }
    await expect(place.getByText('540 × 300')).toBeVisible();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as { chosen?: unknown }).chosen)).toEqual({
      ...{ x: 220, y: 150, width: 540, height: 300 },
    });
    await shot('area-started');
    await page.screenshot({ path: info.outputPath('frame.png') });
  });

  test(`the hint about the keys, ${lang}: both have room, whichever is on (D-215)`, async ({
    page,
  }, info) => {
    const place = page.getByTestId('place');
    for (const taking of ['picture', 'recording']) {
      await open(page, { show: 'taking', width: '232', lang, taking });
      await expect(place.locator('[aria-current]')).toHaveCount(1);
      expect(await faults(place)).toEqual([]);
      const cut = await place
        .locator('.taking-hint > span')
        .evaluateAll((all) => all.filter((node) => node.scrollWidth > node.clientWidth).length);
      expect(cut).toBe(0);
      await page.screenshot({ path: info.outputPath(`${taking}.png`) });
    }
  });

  test(`the card with a tall picture, ${lang}: it can be read beside the form, and nothing touches`, async ({
    page,
  }, info) => {
    const place = page.getByTestId('place');
    const phone = { show: 'card', width: '676', lang, wide: '1179', high: '2556' };
    for (const more of [
      { pictures: '1' } as Record<string, string>,
      { pictures: '6', expected: '6' },
      { pictures: '2', expected: '6', talk: '1' },
    ]) {
      const name = `tall-${Object.values(more).join('-')}`;
      await open(page, { ...phone, ...more });
      const image = place.locator('.mark-canvas image');
      await expect(image).toBeVisible();
      const drawn = await rect(image);
      expect(drawn.width, name).toBeGreaterThanOrEqual(230);
      const form = await rect(place.locator('.finding-form'));
      expect(drawn.x + drawn.width).toBeLessThanOrEqual(form.x);
      expect(await faults(place)).toEqual([]);
      const cut = await place
        .locator('.finding-form .truncate')
        .evaluateAll((all) => all.filter((node) => node.scrollWidth > node.clientWidth).length);
      expect(cut, name).toBe(0);
      // Nothing of the form has to be scrolled to.
      const hidden = await place
        .locator('.finding-form')
        .evaluate((node) => node.scrollHeight - node.clientHeight);
      expect(hidden, name).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
    }
  });

  for (const shape of [
    { width: '560', pictures: '0' } as Record<string, string>,
    { width: '560', pictures: '1' },
    { width: '676', pictures: '1', wide: '1179', high: '2556' },
  ]) {
    const name = `${shape.width} px with ${shape.pictures}`;
    test(`"Expected" grows on the card, ${name}, ${lang}: the picture and Save stay`, async ({
      page,
    }, info) => {
      await open(page, { show: 'card', lang, ...shape });
      const place = page.getByTestId('place');
      const field = place.getByRole('textbox', {
        name: lang === 'id' ? 'Seharusnya' : 'What it should be',
      });
      const image = place.locator('.mark-canvas image');
      if (shape.pictures === '1') await expect(image).toBeVisible();
      const before = shape.pictures === '1' ? await rect(image) : null;
      await field.click();
      const hint = place.locator('.finding-words [aria-hidden]');
      await expect(hint).toBeVisible();
      expect(await hint.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
      for (let line = 1; line <= 8; line += 1) {
        await page.keyboard.type(`${line}. Pay`);
        const { height } = await rect(field);
        expect(height).toBe(18 + 18 * Math.min(line, 6));
        if (before) expect((await rect(image)).height).toBeCloseTo(before.height, 0);
        const [box, save] = [
          await rect(place.locator('.finding-card')),
          await rect(
            place.getByRole('button', { name: lang === 'id' ? 'Simpan' : 'Save', exact: true }),
          ),
        ];
        expect(save.y + save.height).toBeLessThanOrEqual(box.y + box.height - 14);
        expect(await faults(place)).toEqual([]);
        await page.keyboard.press('Shift+Enter');
      }
      await page.screenshot({ path: info.outputPath('expected.png') });
    });
  }

  for (const shape of [
    { width: '560' } as Record<string, string>,
    { width: '676', wide: '1179', high: '2556' },
  ]) {
    test(`numbers and texts on a picture above or beside the form, ${shape.width} px, ${lang}: put, written, moved, and nothing touches`, async ({
      page,
    }, info) => {
      const id = lang === 'id';
      await open(page, { show: 'card', lang, pictures: '1', ...shape });
      const place = page.getByTestId('place');
      const button = (name: string | RegExp) => place.getByRole('button', { name });
      const canvas = (await place.locator('.mark-canvas').boundingBox()) ?? {
        x: 0,
        y: 0,
        width: 0,
      };
      const field = place.getByRole('textbox', {
        name: id ? 'Teks di gambar' : 'Text on the picture',
      });

      await button(id ? /^Nomor, urut/ : /^Number, counts/).click();
      for (const x of [60, 120, 180]) await page.mouse.click(canvas.x + x, canvas.y + 50);
      /** The row of tools at its fullest ends where the picture does. */
      const fits = async () => {
        const close = (await button(id ? /^Tutup/ : /^Close/).boundingBox()) ?? { x: 0, width: 0 };
        const edge = await rect(place.locator('.finding-body'));
        expect(close.x + close.width).toBeLessThanOrEqual(edge.x + edge.width + 0.5);
        expect(await faults(place)).toEqual([]);
      };
      await button(id ? 'Nomor 2' : 'Number 2').click();
      await page.keyboard.press('Backspace');
      await fits();
      await button(id ? 'Nomor 3' : 'Number 3').click();
      await fits();
      await page.screenshot({ path: info.outputPath('numbers.png') });
      await button(id ? /^Nomori ulang/ : /^Number again/).click();
      await expect(button(id ? 'Nomor 2' : 'Number 2')).toBeVisible();

      await button(id ? 'Teks' : 'Text')
        .first()
        .click();
      await page.mouse.click(canvas.x + canvas.width - 60, canvas.y + 110);
      await expect(field).toBeFocused();
      await page.screenshot({ path: info.outputPath('writing.png') });
      const box = (await field.boundingBox()) ?? { x: 0, width: 0 };
      expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
      await page.keyboard.type('Harusnya diskon 10% di sini');
      // A press beside it ends the writing and does not begin another one.
      await page.mouse.click(canvas.x + 120, canvas.y + 150);
      await expect(field).toHaveCount(0);
      const text = place.locator('.mark[data-kind=text]');
      await expect(text).toHaveCount(1);
      await expect(text.locator('text')).toHaveText(['Harusnya diskon 10%', 'di sini']);

      // Put too near the edge it is shown further in, and it follows the pointer from there at once.
      const before = (await text.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
      const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 40, y + 10, { steps: 4 });
      await page.mouse.up();
      const after = (await text.boundingBox()) ?? { x: 0, y: 0 };
      expect(Math.abs(before.x - 40 - after.x)).toBeLessThan(4);
      expect(Math.abs(before.y + 10 - after.y)).toBeLessThan(4);

      await text.dblclick();
      await expect(field).toHaveValue('Harusnya diskon 10% di sini');
      await page.keyboard.press('Escape');
      await expect(text).toHaveCount(1);
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('card.png') });
    });
  }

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
          const frame = one.closest('figure > div')?.getBoundingClientRect().height ?? 0;
          return Math.round(one.getBoundingClientRect().height - frame);
        }),
      );
      expect(cut).toEqual([0, 0]);
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('check.png') });
    });
  }

  for (const [width, high] of [
    [1416, 850],
    [700, 420],
  ] as const) {
    test(`the viewer in a window of ${width} px, ${lang}: all of it, 100%, and the next one`, async ({
      page,
    }, info) => {
      const id = lang === 'id';
      await page.setViewportSize({ width: width + 48, height: high + 48 });
      await open(page, { show: 'zoom', width: String(width), room: String(high), lang });
      const place = page.getByTestId('place');
      const stage = await rect(place.locator('.zoom-stage'));
      const image = place.getByRole('img');
      const status = place.getByRole('status');
      await expect(image).toBeVisible();
      // All of it is in view, in the middle, and nothing else is on it.
      const fit = await rect(image);
      expect(fit.x).toBeGreaterThanOrEqual(stage.x - 1);
      expect(fit.y).toBeGreaterThanOrEqual(stage.y - 1);
      expect(fit.x + fit.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
      expect(fit.y + fit.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
      expect(Math.abs(fit.x + fit.width / 2 - stage.x - stage.width / 2)).toBeLessThan(1.5);
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('zoom.png') });

      // A double click goes to 100% where the pointer is, and a drag moves it.
      const from = { x: fit.x + fit.width / 4, y: fit.y + fit.height / 2 };
      await page.mouse.dblclick(from.x, from.y);
      await expect(status).toContainText('100%');
      const large = await rect(image);
      expect(large.width).toBeCloseTo(2560, 0);
      expect(Math.abs((from.x - large.x) / large.width - 0.25)).toBeLessThan(0.01);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x - 40, from.y, { steps: 3 });
      await page.mouse.up();
      expect((await rect(image)).x).toBeCloseTo(large.x - 40, 0);

      await page.keyboard.press('ArrowRight');
      await expect(status).toContainText(id ? 'Sekarang, gambar 2' : 'Now, picture 2');
      await expect(status).not.toContainText('100%');
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => (window as { zoomClosed?: unknown }).zoomClosed)).toEqual({
        ...{ at: 1, back: true },
      });
    });
  }

  test(`drawing in the viewer, ${lang}: a mark stays on its place at every zoom`, async ({
    page,
  }, info) => {
    const id = lang === 'id';
    await page.setViewportSize({ width: 1060, height: 700 });
    await open(page, { show: 'zoom', width: '1012', room: '640', lang, draw: '1' });
    const place = page.getByTestId('place');
    const image = place.getByRole('img');
    const tool = (name: string | RegExp) => place.getByRole('button', { name });
    await expect(image).toBeVisible();
    /** Where a mark is, in parts of the picture as it is seen. */
    const share = async (kind: string) => {
      const [on, mark] = [
        await rect(image),
        await rect(place.locator(`.mark[data-kind=${kind}] > :first-child`)),
      ];
      return [
        (mark.x + mark.width / 2 - on.x) / on.width,
        (mark.y + mark.height / 2 - on.y) / on.height,
      ] as const;
    };
    const fit = await rect(image);
    const at = (x: number, y: number) => [fit.x + fit.width * x, fit.y + fit.height * y] as const;

    await tool(id ? /^Kotak/ : /^Box/).click();
    await page.mouse.move(...at(0.4, 0.4));
    await page.mouse.down();
    await page.mouse.move(...at(0.6, 0.6), { steps: 3 });
    await page.mouse.up();
    await tool(id ? /^Nomor, urut/ : /^Number, counts/).click();
    await page.mouse.click(...at(0.3, 0.5));
    for (const [kind, x, y] of [
      ['box', 0.5, 0.5],
      ['number', 0.3, 0.5],
    ] as const) {
      const [seenX, seenY] = await share(kind);
      expect(Math.abs(seenX - x)).toBeLessThan(0.004);
      expect(Math.abs(seenY - y)).toBeLessThan(0.006);
    }
    // The row of tools at its fullest.
    expect(await faults(place)).toEqual([]);
    await page.screenshot({ path: info.outputPath('drawn.png') });

    // Larger, and moved with Space held down: no mark is made, and they go with the picture.
    await page.keyboard.press('Meta+Equal');
    await page.keyboard.press('Meta+Equal');
    const before = await rect(image);
    await page.keyboard.down('Space');
    await page.mouse.move(500, 400);
    await page.mouse.down();
    await page.mouse.move(560, 430, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    expect((await rect(image)).x).toBeCloseTo(before.x + 60, 0);
    expect(Math.abs((await share('box'))[0] - 0.5)).toBeLessThan(0.004);
    await expect(place.locator('.mark')).toHaveCount(2);
    await page.screenshot({ path: info.outputPath('larger.png') });

    // A text starts where the pointer is, and it can be written at this zoom.
    await tool(id ? 'Teks' : 'Text')
      .first()
      .click();
    await page.mouse.click(200, 560);
    await page.keyboard.type('Harusnya 10%');
    await page.screenshot({ path: info.outputPath('writing.png') });
    await page.keyboard.press('Enter');
    const text = await rect(place.locator('.mark[data-kind=text] .mark-edge'));
    expect(Math.abs(text.x - 200)).toBeLessThan(4);
    expect(Math.abs(text.y - 560)).toBeLessThan(4);
    await expect
      .poll(() => page.evaluate(() => (window as { zoomDrawn?: unknown[] }).zoomDrawn?.length))
      .toBe(3);
    await page.keyboard.press('Escape');
    await expect
      .poll(() => page.evaluate(() => (window as { zoomClosed?: unknown }).zoomClosed))
      .toEqual({ at: 0, back: true });
  });

  for (const width of [320, 640]) {
    test(`checking a tall picture at ${width} px, ${lang}: it can be read, and nothing touches`, async ({
      page,
    }, info) => {
      const id = lang === 'id';
      const tall = { pictures: '1', wide: '1179', high: '2556', expected: '5' };
      await open(page, { show: 'findings', width: String(width), lang, ...tall });
      const place = page.getByTestId('place');
      await place.getByRole('button', { name: id ? /^Siap dicek,/ : /^Ready to check,/ }).click();
      await place.getByRole('button', { name: id ? 'Cek 1 temuan' : 'Check 1 finding' }).click();
      const image = place.locator('figure img');
      await expect(image).toBeVisible();
      expect((await rect(image)).height).toBe(width === 320 ? 240 : 320);
      expect(await faults(place)).toEqual([]);
      await page.screenshot({ path: info.outputPath('check.png'), fullPage: true });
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

test('a number and a text are as large on the card as in the file (D-189)', async ({
  page,
}, info) => {
  // The letters are those of the Mac; `native/draw_marks.rs` checks the same file against AppKit.
  test.skip(process.platform !== 'darwin', 'needs the system font of a Mac');
  for (const [at, { picture, mark, widths, box, lines }] of cases.entries()) {
    const [wide = 0, high = 0] = picture;
    await open(page, {
      ...{ show: 'card', width: '560', lang: 'en', pictures: '1' },
      ...{ wide: String(wide), high: String(high), marks: JSON.stringify([mark]) },
    });
    const pin = page.locator('.mark-pin');
    await expect(pin).toBeVisible();
    const seen = await pin.evaluate((node) => {
      const edge = node.querySelector('.mark-edge');
      const number = (one: Element | null, name: string) => Number(one?.getAttribute(name));
      return {
        box: ['x', 'y', 'width', 'height'].map((name) => number(edge, name)),
        lines: [...node.querySelectorAll('text')].map((one) => ({
          text: one.textContent,
          part: number(one, 'textLength') / number(one, 'font-size'),
        })),
      };
    });
    const what = JSON.stringify(mark);
    expect(
      seen.lines.map((line) => line.text),
      what,
    ).toEqual(lines.map(([text]) => text));
    for (const [row, line] of seen.lines.entries()) {
      const file = widths[row] ?? 0;
      expect(Math.abs(line.part - file) / file, `${what}: ${line.part}`).toBeLessThan(0.03);
    }
    // At most a hundredth of the picture apart.
    seen.box.forEach((value, side) =>
      expect(Math.abs(value - (box[side] ?? NaN)), what).toBeLessThan(Math.max(wide, high) / 100),
    );
    await page.screenshot({ path: info.outputPath(`case-${at}.png`) });
  }
});

test.describe('prayers', () => {
  for (const lang of ['en', 'id']) {
    test(`the question, the mark and the choices have room (${lang})`, async ({ page }) => {
      const place = page.getByTestId('place');
      // As wide as the island is (`ISLAND_WIDTH`), with either button beside "Done".
      for (const prayer of ['subuh', 'dzuhur', 'jumat', 'ashar', 'maghrib', 'isya']) {
        for (const what of [{}, { last: '' }] as Record<string, string>[]) {
          await open(page, { show: 'prayer-message', width: '360', lang, prayer, ...what });
          await expect(place.getByRole('button')).toHaveCount(3);
          const cut = await place
            .locator('.truncate, .line-clamp-2')
            .evaluateAll((all) =>
              all
                .filter(
                  (one) =>
                    one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight + 1,
                )
                .map((one) => `${one.textContent} ${one.scrollWidth} > ${one.clientWidth}`),
            );
          expect.soft(cut).toEqual([]);
        }
      }
      for (const what of [{}, { prayed: '' }, { paused: '' }] as Record<string, string>[]) {
        await open(page, { show: 'prayer', width: '600', lang, ...what });
        await expect(place.getByRole('button').first()).toBeVisible();
        expect(await faults(place)).toEqual([]);
        await open(page, { show: 'prayer-settings', width: '520', lang, ...what });
        await expect(place.getByRole('checkbox')).toHaveCount(15);
        expect(await faults(place)).toEqual([]);
      }
    });
  }

  for (const lang of ['en', 'id']) {
    test(`Ramadan has room in the tab, on Home, in a message and in Settings (${lang})`, async ({
      page,
    }, info) => {
      const place = page.getByTestId('place');
      const yes = place.getByRole('button', { name: lang === 'id' ? 'Ya' : 'Yes', exact: true });
      const day = { fasting: '' };
      for (const [show, width, what] of [
        ['ramadan-message', '360', {}],
        ['prayer', '600', { ...day, ramadan: 'open' }],
        ['prayer', '600', day],
        ['ramadan-home', '600', { ramadan: 'open' }],
        ['prayer-settings', '520', { ramadan: 'open' }],
        ['prayer-settings', '520', { ramadan: 'answered' }],
      ] as [string, string, Record<string, string>][]) {
        await open(page, { show, width, lang, ...what });
        await expect(place.getByRole('button').first()).toBeVisible();
        await expect(yes).toHaveCount(
          what.ramadan === 'open' || show === 'ramadan-message' ? 1 : 0,
        );
        const cut = await place
          .locator('.truncate, .line-clamp-2')
          .evaluateAll((all) =>
            all
              .filter(
                (one) =>
                  one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight + 1,
              )
              .map((one) => `${one.textContent} ${one.scrollWidth} > ${one.clientWidth}`),
          );
        expect.soft(cut, show).toEqual([]);
        if (show !== 'ramadan-message') expect.soft(await faults(place), show).toEqual([]);
        await page.screenshot({
          path: info.outputPath(`${show}-${what.ramadan ?? 'plain'}.png`),
          fullPage: true,
        });
      }
    });
  }

  for (const lang of ['en', 'id']) {
    test(`a meeting over two prayers is said whole (${lang})`, async ({ page }, info) => {
      const place = page.getByTestId('place');
      for (const [show, width] of [
        ['meeting-message', '360'],
        ['meeting-home', '560'],
      ] as const) {
        await open(page, { show, width, lang });
        const words = place.getByText(show === 'meeting-home' ? /19:25/ : /17:30/);
        await expect(words).toBeVisible();
        const lines = show === 'meeting-home' ? words : place.locator('.truncate, .line-clamp-2');
        const cut = await lines.evaluateAll((all) =>
          all.filter(
            (one) => one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight + 1,
          ),
        );
        expect(cut, show).toHaveLength(0);
        await page.screenshot({ path: info.outputPath(`${show}.png`) });
      }
      await open(page, { show: 'prayer-settings', width: '520', lang });
      await page.screenshot({ path: info.outputPath('settings.png'), fullPage: true });
    });
  }

  test('a prayer is marked and taken back with the keyboard, and the focus stays', async ({
    page,
  }) => {
    await open(page, { show: 'prayer', width: '600', lang: 'en' });
    const mark = page.getByRole('button', { name: 'Mark Asr as prayed' });
    await mark.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Prayed Asr, undo' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(mark).toBeFocused();
  });
});

for (const lang of ['en', 'id']) {
  const say = (en: string, id: string) => (lang === 'id' ? id : en);

  test(`the tabs of the notch and what is under More, ${lang}: nothing touches or is cut (D-195)`, async ({
    page,
  }, info) => {
    const place = page.getByTestId('place');
    const more = place.getByRole('button', { name: say('More', 'Lainnya') });
    // The order they come in, and the four longest names first.
    for (const tabs of ['', 'prayer,checkin,findings,notes,home,todos,docs,code,timer,music']) {
      for (const active of ['home', 'timer', 'findings', 'todos']) {
        await open(page, { show: 'tabs', width: '640', lang, active, ...(tabs && { tabs }) });
        await expect(more).toBeVisible();
        expect(await faults(place), `${tabs} ${active}`).toEqual([]);
        const cut = await place
          .locator('.truncate')
          .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth).length);
        expect(cut, `${tabs} ${active}`).toBe(0);
      }
    }
    await open(page, { show: 'tabs', width: '640', lang });
    await more.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemradio').first()).toBeFocused();
    expect(await faults(menu)).toEqual([]);
    await page.screenshot({ path: info.outputPath('more.png') });
    // Three in a row: down from the first is the fourth.
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitemradio').nth(3)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(place.getByRole('tab', { name: 'Timer', selected: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('guest.png') });
  });

  test(`a message about a finding is said whole, ${lang} (D-194)`, async ({ page }, info) => {
    const place = page.getByTestId('place');
    for (const what of [{}, { asked: '' }] as Record<string, string>[]) {
      await open(page, { show: 'findings-message', width: '360', lang, ...what });
      await expect(place.getByRole('button')).toHaveCount(2);
      const cut = await place
        .locator('.truncate, .line-clamp-2')
        .evaluateAll((all) =>
          all
            .filter(
              (one) => one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight + 1,
            )
            .map((one) => one.textContent),
        );
      expect(cut).toEqual([]);
      await page.screenshot({ path: info.outputPath(`message-${Object.keys(what).join()}.png`) });
    }
  });

  test(`"Tomorrow" takes the place of the date, ${lang}: the title does not move`, async ({
    page,
  }, info) => {
    await open(page, { show: 'todos-home', width: '560', lang });
    const row = page.getByRole('listitem').first();
    const title = row.locator('.truncate').first();
    const before = await title.boundingBox();
    await row.hover();
    const button = row.getByRole('button', { name: say('Move to tomorrow', 'besok') });
    await expect(button).toHaveCSS('opacity', '1');
    const [words, box] = [await title.boundingBox(), await button.boundingBox()];
    expect(words).toEqual(before);
    expect((words?.x ?? 0) + (words?.width ?? 0)).toBeLessThanOrEqual(box?.x ?? 0);
    await expect(row.locator('.tabular-nums').locator('..')).toHaveCSS('opacity', '0');
    await page.screenshot({ path: info.outputPath('tomorrow.png') });
  });
}

// An open todo (D-198), with the keyboard alone. Its boxes hang over the page, so they are looked at on their own.
for (const width of [260, 320, 640]) {
  for (const lang of ['en', 'id']) {
    test(`an open todo at ${width} px, ${lang}: nothing touches, with 0 to 20 steps and every box`, async ({
      page,
    }) => {
      const id = lang === 'id';
      const what = { show: 'todo', width: String(width), lang };
      const kinds: Record<string, string>[] = [
        { bare: '' },
        { steps: '3', long: '' },
        // As high as all of it, since what is scrolled away would seem to lie on the head.
        { steps: '20', series: '', room: '1500' },
      ];
      for (const more of kinds) {
        await open(page, { ...what, ...more });
        const todo = page.locator('section').first();
        const title = todo.getByRole('textbox', { name: id ? 'Judul' : 'Title' });
        await expect(title).toBeFocused();
        if (!('bare' in more)) await expect(todo.locator('.cm-editor')).toBeVisible();
        if ('steps' in more)
          await expect(todo.getByRole('listitem')).toHaveCount(Number(more.steps));
        expect(await faults(page.getByTestId('place'))).toEqual([]);
        // The whole title can be read, and only the middle scrolls.
        expect(await title.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThan(
          2,
        );
        const close = await rect(todo.getByRole('button', { name: id ? 'Tutup' : 'Close' }));
        const place = await rect(page.getByTestId('place'));
        expect(close.y).toBeGreaterThanOrEqual(place.y);
        expect(await page.getByTestId('place').evaluate((node) => node.scrollWidth)).toBe(width);
        // Written on, so "Saved" and Undo stand in the head too.
        await title.press('!');
        await expect(todo.getByRole('button', { name: id ? 'Urungkan' : 'Undo' })).toBeVisible();
        expect(await faults(page.getByTestId('place'))).toEqual([]);
        const chips = todo.locator('button[aria-haspopup="dialog"]');
        await expect(chips).toHaveCount(3);
        for (const chip of await chips.all()) {
          await chip.press('Enter');
          const box = page.getByRole('dialog');
          await expect(box).toBeVisible();
          expect(await faults(box)).toEqual([]);
          const { x, y, width: wide, height } = await rect(box);
          const view = page.viewportSize() ?? { width: 0, height: 0 };
          expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
          expect(x + wide).toBeLessThanOrEqual(view.width);
          expect(y + height).toBeLessThanOrEqual(view.height);
          await page.keyboard.press('Escape');
          await expect(box).toHaveCount(0);
          await expect(chip).toBeFocused();
        }
        // On leaving, a repeating one asks, and its question fits as well.
        await title.press('Enter');
        if ('series' in more) {
          const ask = todo.getByRole('group', { name: /\?$/ });
          await expect(ask).toBeVisible();
          expect(await faults(page.getByTestId('place'))).toEqual([]);
          await ask.getByRole('button').first().press('Enter');
        }
        await expect(page.getByText('closed')).toBeVisible();
      }
    });
  }
}

test('only the middle of an open todo scrolls, and it has room for the note', async ({ page }) => {
  await open(page, { show: 'todo', width: '640', lang: 'en', steps: '20', series: '' });
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.press('!');
  await page.getByRole('textbox', { name: 'Notes' }).scrollIntoViewIfNeeded();
  await expect(title).not.toBeInViewport();
  const place = await rect(page.getByTestId('place'));
  const close = page.getByRole('button', { name: 'Close' });
  expect((await rect(close)).y).toBeGreaterThanOrEqual(place.y);
  await close.press('Enter');
  const ask = await rect(page.getByRole('group', { name: /^Change only this one/ }));
  expect(ask.y + ask.height).toBeLessThanOrEqual(place.y + place.height);
  expect(ask.height).toBeGreaterThan(20);
});

test('the note of an open todo is written in the editor of notes and stored as its text', async ({
  page,
}) => {
  await open(page, { show: 'todo', width: '640', lang: 'en', bare: '' });
  await page.getByRole('button', { name: 'Add a note' }).press('Enter');
  const note = page.getByRole('textbox', { name: 'Notes' });
  await expect(note).toBeFocused();
  await page.keyboard.type('buy a can');
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Meta+B');
  await page.keyboard.press('Meta+Enter');
  await expect(page.getByText('closed')).toBeVisible();
  const calls = await page.evaluate(
    () => (window as { todoCalls?: [string, string, { notes?: string }][] }).todoCalls ?? [],
  );
  expect(calls.at(-1)?.[2]).toMatchObject({ notes: '**buy a can**' });
});

test('Undo puts the words back in the fields of an open todo too', async ({ page }) => {
  await open(page, { show: 'todo', width: '640', lang: 'en' });
  const note = page.getByRole('textbox', { name: 'Notes' });
  await note.focus();
  await page.keyboard.press('Meta+A');
  await page.keyboard.type('something else');
  await page.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(note).toContainText('final');
  await expect(note).not.toContainText('something else');
});

for (const lang of ['en', 'id'] as const) {
  for (const width of [320, 640]) {
    test(`private notes at ${width} px, ${lang}: nothing touches or breaks`, async ({
      page,
    }, info) => {
      const say = (en: string, id: string) => (lang === 'id' ? id : en);
      const place = page.getByTestId('place');
      // A sheet is a button with its pin on it and a text of more lines.
      const wrong = async () =>
        (await faults(place)).filter((fault) => !/^(Edit|Ubah) /.test(fault));
      await open(page, { show: 'note', width: String(width), lang, privacy: 'link' });
      await expect(place.getByText(say('Private', 'Privat'), { exact: true })).toBeVisible();
      await expect(place.getByText('three')).toHaveCount(0);
      expect(await wrong()).toEqual([]);
      await page.screenshot({ path: info.outputPath('list.png') });
      await place.getByRole('button', { name: /First/ }).first().focus();
      await page.keyboard.press('Enter');
      await expect(place.locator('.cm-editor')).toBeVisible();
      expect(await wrong()).toEqual([]);
      await page.screenshot({ path: info.outputPath('open.png') });
    });
  }
}

for (const lang of ['en', 'id'] as const) {
  for (const width of [260, 320, 640]) {
    test(`secret text at ${width} px, ${lang}: shown, moved and made without touching the rest`, async ({
      page,
    }, info) => {
      const say = (en: string, id: string) => (lang === 'id' ? id : en);
      await open(page, { show: 'note', width: String(width), lang, secret: '1' });
      const place = page.getByTestId('place');
      await expect(place.getByText('{{secret')).toHaveCount(0);
      await place
        .getByRole('button', { name: /Meeting$/ })
        .first()
        .click();
      const text = place.locator('.cm-content');
      const chips = place.locator('.cm-md-secret');
      await expect(chips).toHaveText(/^••••••/);
      const inside = async (chip: Locator) => {
        const [a, b] = [await rect(chip), await rect(text)];
        expect(a.x).toBeGreaterThanOrEqual(b.x - 0.5);
        expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
      };
      await inside(chips);
      await page.screenshot({ path: info.outputPath('hidden.png') });

      // With the keyboard: from the text to "Show", which stays under it.
      const show = chips.getByRole('button', { name: say('Show', 'Lihat') });
      await show.focus();
      await page.keyboard.press('Enter');
      await expect(chips).toContainText('Kopi-Senja-42');
      await expect(chips.getByRole('button', { name: say('Hide', 'Tutup') })).toBeFocused();
      await inside(chips);
      await page.screenshot({ path: info.outputPath('shown.png') });

      // "hunter2", the last word, becomes one with the key.
      await text.click();
      await page.keyboard.press('Meta+ArrowDown');
      await page.keyboard.press('Alt+Shift+ArrowLeft');
      await page.keyboard.press('Meta+Shift+H');
      await expect(chips).toHaveCount(2);
      await expect(text).not.toContainText('hunter2');
      expect(await faults(place.locator('.note-open'))).toEqual([]);
      await page.keyboard.press('Meta+Z');
      await expect(text).not.toContainText('hunter2');
      await page.screenshot({ path: info.outputPath('made.png') });

      // Cut and pasted in the same note it is still a secret.
      await page.keyboard.press('Meta+A');
      await page.keyboard.press('Meta+X');
      await expect(chips).toHaveCount(0);
      await page.keyboard.press('Meta+V');
      await expect(chips).toHaveCount(2);

      // Without a selection it asks for the text in a field, and Esc only leaves the field.
      await page.keyboard.press('Meta+ArrowDown');
      await page.keyboard.press('Meta+Shift+H');
      const field = place.getByRole('textbox', { name: say('Secret text', 'Teks rahasia') });
      await expect(field).toBeFocused();
      expect(await faults(place.locator('.note-open'))).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);
      await expect(text).toBeFocused();
    });
  }
}
