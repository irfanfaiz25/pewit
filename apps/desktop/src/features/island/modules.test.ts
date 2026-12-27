import { describe, expect, it } from 'vitest';
import { MODULES, moduleRows, moveModule, setModuleVisible, visibleModules } from './modules';

const none = { order: [], hidden: [] };
const ids = (pref: Parameters<typeof visibleModules>[0]) =>
  visibleModules(pref).map((module) => module.id);

describe('modules', () => {
  it('shows every tab in the built-in order until the person chooses', () => {
    expect(ids(none)).toEqual(MODULES.map((module) => module.id));
  });

  it('follows the chosen order and puts tabs it does not name after, in the built-in order', () => {
    expect(ids({ order: ['docs', 'todos'], hidden: [] })).toEqual([
      'home',
      'docs',
      'todos',
      'notes',
      'checkin',
      'findings',
      'code',
      'timer',
      'prayer',
      'music',
    ]);
  });

  it('ignores ids it does not know, and keeps Home first and shown', () => {
    const pref = { order: ['nope', 'home', 'notes'], hidden: ['home', 'ghost', 'docs'] };
    expect(ids(pref)).toEqual([
      'home',
      'notes',
      'todos',
      'checkin',
      'findings',
      'code',
      'timer',
      'prayer',
      'music',
    ]);
  });

  it('hides and shows a tab, writing the whole order down', () => {
    const hidden = setModuleVisible(none, 'notes', false);
    expect(hidden).toEqual({
      order: ['todos', 'notes', 'docs', 'checkin', 'findings', 'code', 'timer', 'prayer', 'music'],
      hidden: ['notes'],
    });
    expect(ids(hidden)).not.toContain('notes');
    expect(setModuleVisible(hidden, 'notes', true).hidden).toEqual([]);
  });

  it('cannot hide Home', () => {
    expect(setModuleVisible(none, 'home', false)).toEqual(setModuleVisible(none, 'home', true));
    expect(ids(setModuleVisible(none, 'home', false))[0]).toBe('home');
  });

  it('moves a tab by one place, but never past Home or the ends', () => {
    const moved = moveModule(none, 'docs', -1);
    expect(ids(moved)).toEqual([
      'home',
      'todos',
      'docs',
      'notes',
      'checkin',
      'findings',
      'code',
      'timer',
      'prayer',
      'music',
    ]);
    expect(moveModule(none, 'todos', -1)).toBe(none);
    expect(moveModule(none, 'music', 1)).toBe(none);
    expect(moveModule(none, 'home', 1)).toBe(none);
    expect(moveModule(none, 'ghost', 1)).toBe(none);
  });

  it('moves a hidden tab too, and it stays hidden', () => {
    const pref = moveModule({ order: [], hidden: ['docs'] }, 'docs', -1);
    expect(moduleRows(pref).find((row) => row.module.id === 'docs')?.visible).toBe(false);
    expect(moduleRows(pref).map((row) => row.module.id)).toEqual([
      'home',
      'todos',
      'docs',
      'notes',
      'checkin',
      'findings',
      'code',
      'timer',
      'prayer',
      'music',
    ]);
  });
});
