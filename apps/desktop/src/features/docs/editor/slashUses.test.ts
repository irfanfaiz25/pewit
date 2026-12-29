import { beforeEach, describe, expect, it } from 'vitest';
import { SLASH_ITEMS } from './slash';
import { countSlashUse, mostUsedFirst, slashUses } from './slashUses';

beforeEach(() => localStorage.clear());
const order = () => mostUsedFirst(SLASH_ITEMS, slashUses()).map((item) => item.id);

describe('the order of the / menu', () => {
  it('has the three most used first, and the rest as it was', () => {
    const usual = SLASH_ITEMS.map((item) => item.id);
    expect(order()).toEqual(usual);
    for (const id of [
      'table',
      'codeBlock',
      'codeBlock',
      'quote',
      'quote',
      'quote',
      'h1',
      'h1',
    ] as const) {
      countSlashUse(id);
    }
    const front = ['quote', 'h1', 'codeBlock'];
    expect(order()).toEqual([...front, ...usual.filter((id) => !front.includes(id))]);
  });

  it('keeps its order when what is saved cannot be read', () => {
    for (const bad of ['{', '[1]', 'null', '{"h1":"x","h2":-1}']) {
      localStorage.setItem('pewit.slash.uses', bad);
      expect(slashUses()).toEqual({});
    }
  });
});
