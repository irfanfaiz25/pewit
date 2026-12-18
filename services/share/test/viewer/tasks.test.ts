import { beforeEach, describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../viewer/render';
import { enhanceTasks, forgetOld } from '../../viewer/tasks';

const WORDS = { progress: (done: number, total: number) => `${done} of ${total} done` };
const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;

/** A small Storage: the test environment's own `localStorage` is not the same on every Node. */
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  [name: string]: unknown;
}
let localStorage: MemoryStorage;

function page(markdown: string): HTMLElement {
  const article = document.createElement('article');
  article.innerHTML = renderMarkdown(markdown);
  document.body.append(article);
  return article;
}
const boxes = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.box')];

beforeEach(() => {
  localStorage = new MemoryStorage();
  document.body.replaceChildren();
});

describe('ticking tasks on the shared page', () => {
  it('makes each box a checkbox with the task as its name', () => {
    const root = page('- [ ] write\n- [x] ship\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    const [first, second] = boxes(root);
    expect(first?.getAttribute('role')).toBe('checkbox');
    expect(first?.getAttribute('aria-label')).toBe('write');
    expect(first?.getAttribute('aria-checked')).toBe('false');
    expect(second?.getAttribute('aria-checked')).toBe('true');
    expect(root.querySelector('.sr')).toBeNull();
  });

  it('ticks and unticks with a click, and with Space and Enter', () => {
    const root = page('- [ ] a\n- [ ] b\n- [ ] c\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    const [a, b] = boxes(root);
    a?.click();
    expect(a?.getAttribute('aria-checked')).toBe('true');
    a?.click();
    expect(a?.getAttribute('aria-checked')).toBe('false');
    b?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(b?.classList.contains('done')).toBe(true);
    b?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(b?.classList.contains('done')).toBe(false);
    b?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(b?.classList.contains('done')).toBe(false);
  });

  it('remembers the ticks in this browser, for this link only', () => {
    const first = page('- [ ] a\n- [x] b\n');
    enhanceTasks(first, 'abc', localStorage, WORDS, NOW);
    boxes(first)[0]?.click();
    boxes(first)[1]?.click();

    const again = page('- [ ] a\n- [x] b\n');
    enhanceTasks(again, 'abc', localStorage, WORDS, NOW);
    expect(boxes(again).map((box) => box.classList.contains('done'))).toEqual([true, false]);

    const other = page('- [ ] a\n- [x] b\n');
    enhanceTasks(other, 'xyz', localStorage, WORDS, NOW);
    expect(boxes(other).map((box) => box.classList.contains('done'))).toEqual([false, true]);
  });

  it('keeps only what differs from the doc, and nothing when back to it', () => {
    const root = page('- [ ] a\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    boxes(root)[0]?.click();
    expect(localStorage.getItem('pewit.share.ticks.abc')).not.toBeNull();
    boxes(root)[0]?.click();
    expect(localStorage.getItem('pewit.share.ticks.abc')).toBeNull();
  });

  it('starts a task afresh when an update changes its text or place', () => {
    const before = page('- [ ] a\n- [ ] b\n');
    enhanceTasks(before, 'abc', localStorage, WORDS, NOW);
    boxes(before)[1]?.click();

    const after = page('- [ ] a\n- [ ] b renamed\n');
    enhanceTasks(after, 'abc', localStorage, WORDS, NOW);
    expect(boxes(after)[1]?.classList.contains('done')).toBe(false);
  });

  it('follows the doc where the reader changed nothing, including an update that ticks a task', () => {
    const before = page('- [ ] a\n');
    enhanceTasks(before, 'abc', localStorage, WORDS, NOW);
    const after = page('- [x] a\n');
    enhanceTasks(after, 'abc', localStorage, WORDS, NOW);
    expect(boxes(after)[0]?.classList.contains('done')).toBe(true);
  });

  it('works for nested and mixed lists', () => {
    const root = page('- [ ] parent\n  - [ ] child\n- plain\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    expect(boxes(root).map((box) => box.getAttribute('aria-label'))).toEqual(['parent', 'child']);
    boxes(root)[1]?.click();
    expect(boxes(root)[0]?.classList.contains('done')).toBe(false);
  });

  it('does nothing to a page without tasks', () => {
    const root = page('# Title\n\n- one\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    expect(boxes(root)).toHaveLength(0);
    expect(localStorage.length).toBe(0);
  });

  it('survives a browser that refuses storage, and keeps the ticks until the page closes', () => {
    const refusing = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => {
        throw new Error('no');
      },
      key: () => null,
      length: 0,
    } as unknown as Storage;
    const root = page('- [ ] a\n');
    expect(() => enhanceTasks(root, 'abc', refusing, WORDS, NOW)).not.toThrow();
    boxes(root)[0]?.click();
    expect(boxes(root)[0]?.classList.contains('done')).toBe(true);
    expect(() => enhanceTasks(page('- [ ] a\n'), 'abc', null, WORDS, NOW)).not.toThrow();
  });

  it('ignores damaged stored data', () => {
    localStorage.setItem('pewit.share.ticks.abc', '{not json');
    localStorage.setItem('pewit.share.ticks.def', JSON.stringify({ t: NOW, o: { '0:x': 'yes' } }));
    const root = page('- [ ] a\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    enhanceTasks(page('- [ ] a\n'), 'def', localStorage, WORDS, NOW);
    expect(boxes(root)[0]?.classList.contains('done')).toBe(false);
  });
});

describe('forgetting old links', () => {
  it('removes what was kept for links older than a month, and only that', () => {
    localStorage.setItem(
      'pewit.share.ticks.old',
      JSON.stringify({ t: NOW - 40 * DAY, o: { a: true } }),
    );
    localStorage.setItem('pewit.share.ticks.new', JSON.stringify({ t: NOW - DAY, o: { a: true } }));
    localStorage.setItem('unrelated', 'keep');
    forgetOld(localStorage, NOW);
    expect(localStorage.getItem('pewit.share.ticks.old')).toBeNull();
    expect(localStorage.getItem('pewit.share.ticks.new')).not.toBeNull();
    expect(localStorage.getItem('unrelated')).toBe('keep');
  });
});

describe('progress above a task list', () => {
  const lines = (root: HTMLElement) =>
    [...root.querySelectorAll('.progress')].map((line) => line.textContent);

  it('counts the done tasks, and follows every tick', () => {
    const root = page('- [x] a\n- [ ] b\n- [ ] c\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    expect(lines(root)).toEqual(['1 of 3 done']);
    boxes(root)[1]?.click();
    expect(lines(root)).toEqual(['2 of 3 done']);
    boxes(root)[0]?.click();
    boxes(root)[1]?.click();
    expect(lines(root)).toEqual(['0 of 3 done']);
  });

  it('puts the line before the list, as a status', () => {
    const root = page('- [ ] a\n- [ ] b\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    const line = root.querySelector('.progress');
    expect(line?.getAttribute('role')).toBe('status');
    expect(line?.nextElementSibling?.classList.contains('tasks')).toBe(true);
  });

  it('starts from what this browser kept', () => {
    const first = page('- [ ] a\n- [ ] b\n');
    enhanceTasks(first, 'abc', localStorage, WORDS, NOW);
    boxes(first)[0]?.click();
    const again = page('- [ ] a\n- [ ] b\n');
    enhanceTasks(again, 'abc', localStorage, WORDS, NOW);
    expect(lines(again)).toEqual(['1 of 2 done']);
  });

  it('shows nothing for a single task, a list with none, or an empty doc', () => {
    for (const source of ['- [x] only\n', '- plain\n- items\n', '']) {
      const root = page(source);
      enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
      expect(lines(root)).toEqual([]);
    }
  });

  it('counts a list once, with its nested tasks, and each separate list on its own', () => {
    const root = page('- [x] a\n  - [x] a1\n  - [ ] a2\n- [ ] b\n\ntext\n\n- [ ] c\n- [x] d\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    expect(lines(root)).toEqual(['2 of 4 done', '1 of 2 done']);
  });

  it('leaves a list that mixes tasks and plain items counting only the tasks', () => {
    const root = page('- [x] a\n- plain\n- [ ] b\n');
    enhanceTasks(root, 'abc', localStorage, WORDS, NOW);
    expect(lines(root)).toEqual(['1 of 2 done']);
  });

  it('still counts when storage is refused', () => {
    const root = page('- [ ] a\n- [ ] b\n');
    enhanceTasks(root, 'abc', null, WORDS, NOW);
    boxes(root)[0]?.click();
    expect(lines(root)).toEqual(['1 of 2 done']);
  });
});
