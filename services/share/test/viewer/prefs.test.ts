import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyPrefs,
  DEFAULT_PREFS,
  localStorageOrNull,
  PREFS_KEY,
  readPrefs,
  savePrefs,
} from '../../viewer/prefs';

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

const refusing = (): Storage =>
  ({
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
    removeItem() {
      throw new Error('denied');
    },
  }) as unknown as Storage;

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
});

describe('readPrefs', () => {
  it('starts from the system theme and the normal size, with nothing kept', () => {
    expect(readPrefs(storage)).toEqual(DEFAULT_PREFS);
    expect(readPrefs(null)).toEqual(DEFAULT_PREFS);
  });

  it('reads what was kept', () => {
    storage.setItem(PREFS_KEY, JSON.stringify({ theme: 'dark', size: 'large' }));
    expect(readPrefs(storage)).toEqual({ theme: 'dark', size: 'large' });
  });

  it.each([
    ['not JSON', '{nope'],
    ['null', 'null'],
    ['a number', '7'],
    ['an array', '[1]'],
    ['an empty object', '{}'],
  ])('falls back to the defaults for %s', (_name, raw) => {
    storage.setItem(PREFS_KEY, raw);
    expect(readPrefs(storage)).toEqual(DEFAULT_PREFS);
  });

  it('falls back one choice at a time', () => {
    storage.setItem(PREFS_KEY, JSON.stringify({ theme: 'purple', size: 'large' }));
    expect(readPrefs(storage)).toEqual({ theme: 'system', size: 'large' });
    storage.setItem(PREFS_KEY, JSON.stringify({ theme: 'light', size: 42 }));
    expect(readPrefs(storage)).toEqual({ theme: 'light', size: 'medium' });
  });

  it('survives a browser that refuses storage', () => {
    expect(readPrefs(refusing())).toEqual(DEFAULT_PREFS);
  });
});

describe('savePrefs', () => {
  it('keeps a choice, and forgets everything when the choices are the defaults again', () => {
    savePrefs(storage, { theme: 'light', size: 'medium' });
    expect(readPrefs(storage)).toEqual({ theme: 'light', size: 'medium' });
    savePrefs(storage, DEFAULT_PREFS);
    expect(storage.getItem(PREFS_KEY)).toBeNull();
  });

  it('does not throw where storage is refused, or missing', () => {
    expect(() => savePrefs(refusing(), { theme: 'dark', size: 'small' })).not.toThrow();
    expect(() => savePrefs(null, { theme: 'dark', size: 'small' })).not.toThrow();
  });
});

describe('applyPrefs', () => {
  it('writes the choices as attributes, and leaves none for the defaults', () => {
    const root = document.createElement('html');
    applyPrefs(root, { theme: 'dark', size: 'large' });
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.getAttribute('data-size')).toBe('large');
    applyPrefs(root, DEFAULT_PREFS);
    expect(root.hasAttribute('data-theme')).toBe(false);
    expect(root.hasAttribute('data-size')).toBe(false);
  });
});

describe('localStorageOrNull', () => {
  it('is null, not an error, when the browser refuses it', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    expect(localStorageOrNull()).toBeNull();
    if (original) Object.defineProperty(window, 'localStorage', original);
  });
});
