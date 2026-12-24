import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFS_KEY, readPrefs } from '../../viewer/prefs';
import { stringsFor } from '../../viewer/strings';
import { buildTools } from '../../viewer/tools';

const download = vi.hoisted(() => vi.fn());
vi.mock('../../viewer/download', () => ({ downloadMarkdown: download }));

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

let storage: MemoryStorage;
let root: HTMLElement;

function tools(prefs = readPrefs(storage), language = 'en') {
  const bar = buildTools({
    strings: stringsFor(language),
    markdown: '# Doc\n',
    title: 'Doc',
    prefs,
    storage,
    root,
  });
  document.body.replaceChildren(bar);
  return bar;
}
const pressed = (bar: HTMLElement, group: string) =>
  [...bar.querySelectorAll<HTMLButtonElement>(`.${group} button`)]
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.dataset['value']);

beforeEach(() => {
  storage = new MemoryStorage();
  root = document.createElement('html');
  download.mockClear();
});

describe('page options', () => {
  it('names the row, its groups and every button for a screen reader', () => {
    const bar = tools();
    expect(bar.getAttribute('aria-label')).toBe('Page options');
    expect([...bar.querySelectorAll('.group')].map((g) => g.getAttribute('aria-label'))).toEqual([
      'Theme',
      'Text size',
    ]);
    for (const button of bar.querySelectorAll('button')) {
      expect(button.type).toBe('button');
      expect(button.getAttribute('aria-label') ?? button.textContent).toBeTruthy();
    }
  });

  it('starts on the system theme and the normal size', () => {
    const bar = tools();
    expect(pressed(bar, 'theme')).toEqual(['system']);
    expect(pressed(bar, 'size')).toEqual(['medium']);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('shows the choice that was kept', () => {
    storage.setItem(PREFS_KEY, JSON.stringify({ theme: 'dark', size: 'small' }));
    const bar = tools();
    expect(pressed(bar, 'theme')).toEqual(['dark']);
    expect(pressed(bar, 'size')).toEqual(['small']);
  });

  it('applies a theme at once, moves the mark, and keeps it', () => {
    const bar = tools();
    bar.querySelector<HTMLButtonElement>('.theme [data-value="dark"]')?.click();
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(pressed(bar, 'theme')).toEqual(['dark']);
    expect(readPrefs(storage).theme).toBe('dark');
    bar.querySelector<HTMLButtonElement>('.theme [data-value="light"]')?.click();
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(pressed(bar, 'theme')).toEqual(['light']);
  });

  it('applies a text size, and keeps it next to the theme', () => {
    const bar = tools();
    bar.querySelector<HTMLButtonElement>('.theme [data-value="dark"]')?.click();
    bar.querySelector<HTMLButtonElement>('.size [data-value="large"]')?.click();
    expect(root.getAttribute('data-size')).toBe('large');
    expect(readPrefs(storage)).toEqual({ theme: 'dark', size: 'large' });
  });

  it('forgets everything when the choices go back to the defaults', () => {
    const bar = tools();
    bar.querySelector<HTMLButtonElement>('.theme [data-value="dark"]')?.click();
    bar.querySelector<HTMLButtonElement>('.theme [data-value="system"]')?.click();
    expect(storage.getItem(PREFS_KEY)).toBeNull();
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('survives a reload: the next page starts from what was kept', () => {
    tools().querySelector<HTMLButtonElement>('.size [data-value="small"]')?.click();
    const again = tools();
    expect(pressed(again, 'size')).toEqual(['small']);
  });

  it('still works, for this visit, where the browser refuses storage', () => {
    const refusing = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
      removeItem() {
        throw new Error('denied');
      },
    } as unknown as Storage;
    const bar = buildTools({
      strings: stringsFor('en'),
      markdown: '',
      title: '',
      prefs: readPrefs(refusing),
      storage: refusing,
      root,
    });
    bar.querySelector<HTMLButtonElement>('.theme [data-value="light"]')?.click();
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('exports the markdown and the title it was given', () => {
    tools().querySelector<HTMLButtonElement>('.export-markdown')?.click();
    expect(download).toHaveBeenCalledWith('# Doc\n', 'Doc');
  });

  it('speaks Indonesian', () => {
    const bar = tools(readPrefs(storage), 'id-ID');
    expect(bar.querySelector('.export-button')?.textContent).toBe('Ekspor');
    expect(bar.querySelector('.theme [data-value="dark"]')?.textContent).toBe('Gelap');
    expect(bar.querySelector('.size [data-value="large"]')?.getAttribute('aria-label')).toBe(
      'Teks besar',
    );
  });
});
