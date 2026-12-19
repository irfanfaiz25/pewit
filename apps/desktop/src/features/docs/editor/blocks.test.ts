import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  cursorHeading,
  headingLevel,
  insertDivider,
  insertTable,
  insideNode,
  isList,
  isQuote,
  setHeading,
  toggleCodeBlock,
  toggleInline,
  toggleQuote,
} from './formatting';
import { markdownSupport } from './markdownSupport';

/** A parsed state with `|` as the cursor, or `[` `]` around the selection. */
function at(text: string): EditorState {
  const cursor = text.includes('|');
  const start = cursor ? text.indexOf('|') : text.indexOf('[');
  const doc = cursor ? text.replace('|', '') : text.replace('[', '').replace(']', '');
  const end = cursor ? start : text.indexOf(']') - 1;
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(start, end),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

/** The text after a change, with the cursor as `|` (or the selection as `[` `]`). */
function after(state: EditorState, spec: TransactionSpec): string {
  const next = state.update(spec).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}|${doc.slice(from)}`
    : `${doc.slice(0, from)}[${doc.slice(from, to)}]${doc.slice(to)}`;
}

describe('headings', () => {
  it('reads the level of a line', () => {
    expect(headingLevel('# a')).toBe(1);
    expect(headingLevel('### a')).toBe(3);
    expect(headingLevel('#a')).toBe(0);
    expect(headingLevel('plain')).toBe(0);
    expect(headingLevel('##')).toBe(2);
  });

  it('makes a line a heading, changes its level, and takes it off when pressed again', () => {
    const plain = at('Go|als');
    expect(after(plain, setHeading(plain, 2))).toBe('## Go|als');
    const h2 = at('## Go|als');
    expect(after(h2, setHeading(h2, 1))).toBe('# Go|als');
    expect(after(h2, setHeading(h2, 2))).toBe('Go|als');
    expect(after(h2, setHeading(h2, 0))).toBe('Go|als');
  });

  it('turns every selected line into the same heading, skipping blank lines', () => {
    const state = at('[one\n\ntwo]');
    expect(state.update(setHeading(state, 3)).state.doc.toString()).toBe('### one\n\n### two');
  });

  it('tells the level of the line the cursor is on', () => {
    expect(cursorHeading(at('## a|b'))).toBe(2);
    expect(cursorHeading(at('a|b'))).toBe(0);
  });
});

describe('quotes', () => {
  it('quotes and unquotes lines, keeping a blank line inside the quote', () => {
    const state = at('[one\n\ntwo]');
    const quoted = state.update(toggleQuote(state)).state;
    expect(quoted.doc.toString()).toBe('> one\n>\n> two');
    const back = EditorState.create({
      doc: quoted.doc.toString(),
      selection: EditorSelection.range(0, quoted.doc.length),
    });
    expect(back.update(toggleQuote(back)).state.doc.toString()).toBe('one\n\ntwo');
  });

  it('knows when the lines are quoted', () => {
    expect(isQuote(at('> a|b'))).toBe(true);
    expect(isQuote(at('a|b'))).toBe(false);
  });
});

describe('code blocks', () => {
  it('makes an empty block with the cursor inside on an empty line', () => {
    const state = at('text\n|');
    expect(after(state, toggleCodeBlock(state))).toBe('text\n```\n|\n```');
  });

  it('fences the selected lines', () => {
    const state = at('[a = 1\nb = 2]');
    expect(state.update(toggleCodeBlock(state)).state.doc.toString()).toBe(
      '```\na = 1\nb = 2\n```',
    );
  });

  it('takes the fences away when the cursor is in a block', () => {
    const state = at('before\n```\nco|de\n```\nafter');
    expect(state.update(toggleCodeBlock(state)).state.doc.toString()).toBe('before\ncode\nafter');
  });

  it('knows when the cursor is in a block', () => {
    expect(insideNode(at('```\nco|de\n```'), 'FencedCode')).toBe(true);
    expect(insideNode(at('co|de'), 'FencedCode')).toBe(false);
  });
});

describe('dividers', () => {
  it('adds a divider after the line with a blank line first, so the line stays a paragraph', () => {
    const state = at('Some te|xt');
    expect(after(state, insertDivider(state))).toBe('Some text\n\n---\n|');
  });

  it('uses an empty line, adding the blank line above only when it is needed', () => {
    const below = at('Para\n|');
    expect(after(below, insertDivider(below))).toBe('Para\n\n---\n|');
    const spaced = at('Para\n\n|');
    expect(after(spaced, insertDivider(spaced))).toBe('Para\n\n---\n|');
  });
});

describe('tables', () => {
  const TABLE = '|     |     |\n| --- | --- |\n|     |     |';

  it('puts a table on an empty line with the cursor in the first header cell', () => {
    const state = at('|');
    expect(after(state, insertTable(state, 1, 2))).toBe(
      '| |    |     |\n| --- | --- |\n|     |     |',
    );
  });

  it('keeps a blank line between the table and the text around it', () => {
    const above = at('Intro te|xt');
    expect(above.update(insertTable(above, 1, 2)).state.doc.toString()).toBe(
      `Intro text\n\n${TABLE}`,
    );
    const between = at('Intro\n|\nOutro');
    expect(between.update(insertTable(between, 1, 2)).state.doc.toString()).toBe(
      `Intro\n\n${TABLE}\n\nOutro`,
    );
  });

  it('makes a table the Markdown parser reads as one', () => {
    const state = at('|');
    const next = state.update(insertTable(state, 2, 3)).state;
    ensureSyntaxTree(next, next.doc.length, 5000);
    const moved = next.update({ selection: { anchor: 2 } }).state;
    expect(insideNode(moved, 'Table')).toBe(true);
  });
});

describe('inline styles', () => {
  it('toggles strikethrough and inline code like bold', () => {
    const strike = at('a [b] c');
    expect(after(strike, toggleInline(strike, '~~'))).toBe('a ~~[b]~~ c');
    const code = at('a ~~[b]~~ c');
    expect(after(code, toggleInline(code, '~~'))).toBe('a [b] c');
    const tick = at('a [b] c');
    expect(after(tick, toggleInline(tick, '`'))).toBe('a `[b]` c');
  });

  it('tells which style the cursor is in', () => {
    expect(insideNode(at('a **b|c** d'), 'StrongEmphasis')).toBe(true);
    expect(insideNode(at('a ~~b|c~~ d'), 'Strikethrough')).toBe(true);
    expect(insideNode(at('a `b|c` d'), 'InlineCode')).toBe(true);
    expect(insideNode(at('a b|c d'), 'StrongEmphasis')).toBe(false);
  });

  it('tells the kind of list the lines are', () => {
    expect(isList(at('- [ ] t|ask'), 'task')).toBe(true);
    expect(isList(at('- [ ] t|ask'), 'bullet')).toBe(false);
    expect(isList(at('1. o|ne'), 'ordered')).toBe(true);
  });
});
