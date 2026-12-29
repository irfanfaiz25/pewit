// Two developers on one link, each in a browser of their own, told what to do line by line (21F). Not run by hand: the test
// `dev_service_talks_with_two_developers` of the app starts it and is Pewit on the other side.
//
// The first line is the link. Every other is JSON: {"who": 0 or 1, "do": "ask" | "fix" | "see", "text": …, "state": …,
// "talk": […]}. It answers "ok" to each, or says what was wrong and ends.

import { createInterface } from 'node:readline';
import { chromium, expect, webkit } from '@playwright/test';

const NAMES = ['Dina', 'Budi'];
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const { value: link } = await lines.next();

const browsers = await Promise.all([chromium.launch(), webkit.launch()]);
const pages = await Promise.all(
  browsers.map(async (browser, who) => {
    const page = await browser.newPage({ locale: 'en-US' });
    await page.addInitScript((name) => localStorage.setItem('pewit.share.name', name), NAMES[who]);
    await page.goto(link);
    await expect(page.locator('li.finding')).toHaveCount(1);
    return page;
  }),
);

const STEPS = {
  async ask(page, { text }) {
    await page.getByRole('button', { name: /^Ask/ }).click();
    await page.keyboard.type(text);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.locator('.talk .words').last()).toHaveText(text);
    await expect(page.locator('form.say')).toHaveCount(0);
  },
  async fix(page) {
    await page.getByRole('button', { name: /^Mark as fixed/ }).click();
    await expect(page.locator('.state')).toHaveText(/^Fixed by/);
  },
  /** Exactly these messages, each once, and this state. */
  async see(page, { talk, state }) {
    await page.reload();
    await expect(page.locator('.state')).toHaveText(state);
    await expect(page.locator('.talk .words')).toHaveText(talk);
  },
};

try {
  console.log('ok');
  for await (const line of lines) {
    const step = JSON.parse(line);
    await STEPS[step.do](pages[step.who], step);
    console.log('ok');
  }
} catch (failure) {
  console.log(String(failure).replaceAll('\n', ' '));
  process.exitCode = 1;
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
