import { describe, expect, it } from 'vitest';
import { COUNT_LIMIT } from '@/components/ui/FindBar';
import { rangesOf } from './domFind';

function page(html: string) {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}
const found = (html: string, query: string) =>
  rangesOf(page(html), query).map((range) => range.toString());

describe('rangesOf', () => {
  it('finds every match in reading order, whatever the capitals', () => {
    expect(found('<h1>Plan</h1><p>The plan, a PLAN.</p>', 'plan')).toEqual([
      'Plan',
      'plan',
      'PLAN',
    ]);
  });

  it('runs through bold text and links', () => {
    expect(found('<p>one <strong>two</strong> <a href="#">three</a></p>', 'e two th')).toEqual([
      'e two th',
    ]);
  });

  it('never goes from one block into the next', () => {
    expect(found('<p>one</p><p>two</p>', 'onetwo')).toEqual([]);
    expect(found('<table><tr><td>a</td><td>b</td></tr></table>', 'ab')).toEqual([]);
    expect(found('<ul><li>x<ul><li>y</li></ul></li></ul>', 'xy')).toEqual([]);
  });

  it('takes the text as it is, not as a pattern', () => {
    expect(found('<p>a.b axb (c)</p>', 'a.b')).toEqual(['a.b']);
    expect(found('<p>a.b axb (c)</p>', '(c')).toEqual(['(c']);
  });

  it('keeps its place after a letter that grows in lower case', () => {
    expect(found('<p>İİ plan</p>', 'plan')).toEqual(['plan']);
  });

  it('finds nothing for an empty query, and stops counting past the limit', () => {
    expect(found('<p>abc</p>', '')).toEqual([]);
    expect(found(`<p>${'a '.repeat(COUNT_LIMIT + 50)}</p>`, 'a')).toHaveLength(COUNT_LIMIT + 1);
  });
});
