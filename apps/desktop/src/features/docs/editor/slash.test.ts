import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import en from '@/lib/i18n/locales/en.json';
import id from '@/lib/i18n/locales/id.json';
import { markdownSupport } from './markdownSupport';
import { filterSlash, SLASH_ITEMS, slashQuery, slashStart } from './slash';

function at(doc: string, cursor: number) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

const english = (key: string) => en.editor.command[key as keyof typeof en.editor.command];
const indonesian = (key: string) => id.editor.command[key as keyof typeof id.editor.command];
const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe('filtering the / menu', () => {
  it('lists every block for an empty query', () => {
    expect(filterSlash(SLASH_ITEMS, '', english)).toHaveLength(SLASH_ITEMS.length);
  });

  it('finds blocks by English and Indonesian words, whatever the language shown', () => {
    expect(ids(filterSlash(SLASH_ITEMS, 'head', english))).toEqual(['h1', 'h2', 'h3']);
    expect(ids(filterSlash(SLASH_ITEMS, 'judul', english))).toEqual(['h1', 'h2', 'h3']);
    expect(ids(filterSlash(SLASH_ITEMS, 'tab', indonesian))).toEqual(['table']);
    expect(ids(filterSlash(SLASH_ITEMS, 'todo', english))).toEqual(['task']);
    expect(ids(filterSlash(SLASH_ITEMS, 'garis', english))).toEqual(['divider']);
  });

  it('finds nothing for a word that matches no block', () => {
    expect(filterSlash(SLASH_ITEMS, 'zzz', english)).toEqual([]);
  });
});

describe('when / opens the menu', () => {
  it('opens at the start of a line or after a space', () => {
    expect(slashStart(at('/', 1))).toBe(0);
    expect(slashStart(at('text /', 6))).toBe(5);
    expect(slashStart(at('one\n/', 5))).toBe(4);
  });

  it('stays text inside a word, a path, code or a link', () => {
    expect(slashStart(at('a/', 2))).toBeNull();
    expect(slashStart(at('`a /`', 4))).toBeNull();
    expect(slashStart(at('```\n/\n```', 5))).toBeNull();
    expect(slashStart(at('[a /](https://x.org)', 4))).toBeNull();
  });

  it('reads what was typed after it, until a space or the cursor leaves', () => {
    expect(slashQuery(at('/hea', 4), 0)).toBe('hea');
    expect(slashQuery(at('/', 1), 0)).toBe('');
    expect(slashQuery(at('/he a', 5), 0)).toBeNull();
    expect(slashQuery(at('/hea', 0), 0)).toBeNull();
    expect(slashQuery(at('/hea\nx', 6), 0)).toBeNull();
    expect(slashQuery(at('hea', 3), 0)).toBeNull();
  });
});
