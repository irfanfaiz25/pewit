import { describe, expect, it } from 'vitest';
import i18n, { detectLanguage } from './index';
import en from './locales/en.json';
import id from './locales/id.json';

function flatten(value: unknown, prefix = ''): string[] {
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [prefix];
}

describe('i18n', () => {
  it('has the same keys in English and Indonesian', () => {
    expect(flatten(id).sort()).toEqual(flatten(en).sort());
  });

  it('detects Indonesian locales and falls back to English', () => {
    expect(detectLanguage('id-ID')).toBe('id');
    expect(detectLanguage('ID')).toBe('id');
    expect(detectLanguage('en-US')).toBe('en');
    expect(detectLanguage('fr-FR')).toBe('en');
    expect(detectLanguage(undefined)).toBe('en');
  });

  it('keeps the page language in step with the language shown (for screen readers)', async () => {
    await i18n.changeLanguage('id');
    expect(document.documentElement.lang).toBe('id');
    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
