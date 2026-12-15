import { describe, expect, it } from 'vitest';
import { headingForAnchor, headingsOf, slugify } from './markdownIt';

describe('slugify (GitHub style)', () => {
  it('makes the anchor of the heading in a real doc', () => {
    expect(
      slugify('MOB-007: LITE packages, FUP and Unlimited speed (dataTier, dailyQuota, fup)'),
    ).toBe('mob-007-lite-packages-fup-and-unlimited-speed-datatier-dailyquota-fup');
  });

  it('lowercases, drops punctuation, turns spaces into hyphens and keeps hyphens and underscores', () => {
    expect(slugify('Hello, World!')).toBe('hello-world');
    expect(slugify('Goals & plans')).toBe('goals--plans');
    expect(slugify('a_b-c d')).toBe('a_b-c-d');
    expect(slugify('Q4 2026')).toBe('q4-2026');
  });

  it('keeps letters of any script', () => {
    expect(slugify('Rapat Mingguan: Évaluation')).toBe('rapat-mingguan-évaluation');
    expect(slugify('日本語 ノート')).toBe('日本語-ノート');
  });

  it('gives nothing for a heading of only symbols', () => {
    expect(slugify('***')).toBe('');
    expect(slugify('')).toBe('');
  });
});

describe('headingsOf', () => {
  const doc =
    '# Title\n\ntext\n\n## Goals\n\n### `code` and **bold**\n\nSetext\n======\n\n## Goals\n\n## Goals\n';

  it('lists the headings in order with their level and line', () => {
    expect(headingsOf(doc).map((h) => [h.level, h.line, h.slug])).toEqual([
      [1, 0, 'title'],
      [2, 4, 'goals'],
      [3, 6, 'code-and-bold'],
      [1, 8, 'setext'],
      [2, 11, 'goals-1'],
      [2, 13, 'goals-2'],
    ]);
  });

  it('finds nothing in text without headings, and leaves a symbol-only heading without an anchor', () => {
    expect(headingsOf('just words\n\n# ***\n').map((h) => h.slug)).toEqual(['']);
    expect(headingsOf('')).toEqual([]);
  });

  it('does not take a # inside a code block for a heading', () => {
    expect(headingsOf('```\n# not a heading\n```\n')).toEqual([]);
  });
});

describe('headingForAnchor', () => {
  const doc = '# One\n\n## MOB-007: LITE (x)\n\n## Rapat Évaluation\n';

  it('finds the heading a link names, with or without the #', () => {
    expect(headingForAnchor(doc, '#mob-007-lite-x')?.line).toBe(2);
    expect(headingForAnchor(doc, 'one')?.line).toBe(0);
  });

  it('forgives case and %-escapes', () => {
    expect(headingForAnchor(doc, '#MOB-007-LITE-X')?.line).toBe(2);
    expect(headingForAnchor(doc, '#rapat-%C3%A9valuation')?.line).toBe(4);
    expect(headingForAnchor(doc, '#rapat-%C3%89valuation')?.line).toBe(4);
    expect(headingForAnchor(doc, '#rapat-évaluation')?.line).toBe(4);
  });

  it('finds nothing for a name no heading has, or a broken escape', () => {
    expect(headingForAnchor(doc, '#missing')).toBeNull();
    expect(headingForAnchor(doc, '#bad%')).toBeNull();
    expect(headingForAnchor(doc, '#')).toBeNull();
  });
});
