import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import {
  insertLink,
  setHeading,
  toggleBold,
  toggleCode,
  toggleCodeBlock,
  toggleInline,
  toggleItalic,
  toggleList,
  toggleQuote,
  toggleStrike,
  type ListKind,
} from './formatting';
import { markdownSupport } from './markdownSupport';

/** A state with `|` as the cursor, or `[` `]` around the selection. */
function at(text: string): EditorState {
  const start = text.indexOf('[') >= 0 ? text.indexOf('[') : text.indexOf('|');
  if (text.includes('|')) {
    return EditorState.create({
      doc: text.replace('|', ''),
      selection: EditorSelection.cursor(start),
      extensions: [markdownSupport()],
    });
  }
  const end = text.indexOf(']') - 1;
  return EditorState.create({
    doc: text.replace('[', '').replace(']', ''),
    selection: EditorSelection.range(start, end),
    extensions: [markdownSupport()],
  });
}

/** The text after a change, with the selection drawn the same way. */
function after(state: EditorState, spec: ReturnType<typeof toggleInline>): string {
  const next = state.update(spec).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}|${doc.slice(from)}`
    : `${doc.slice(0, from)}[${doc.slice(from, to)}]${doc.slice(to)}`;
}

const list = (text: string, kind: ListKind) => {
  const state = EditorState.create({
    doc: text,
    selection: EditorSelection.range(0, text.length),
  });
  return state.update(toggleList(state, kind)).state.doc.toString();
};

describe('toggleInline', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(after(at('a [word] b'), toggleInline(at('a [word] b'), '**'))).toBe('a **[word]** b');
  });

  it('unwraps when the marks are just outside or inside the selection', () => {
    const outside = at('a **[word]** b');
    expect(after(outside, toggleInline(outside, '**'))).toBe('a [word] b');
    const inside = at('a [**word**] b');
    expect(after(inside, toggleInline(inside, '**'))).toBe('a [word] b');
  });

  it('puts no marks in a block of code', () => {
    const doc = '```\nlet a\n```';
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: 4, head: 7 },
        extensions: [markdownSupport()],
      }),
    });
    for (const run of [toggleBold, toggleItalic, toggleStrike, toggleCode]) run(view);
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
  });

  it('puts the cursor between new marks when nothing is selected', () => {
    const empty = at('a | b');
    expect(after(empty, toggleInline(empty, '_'))).toBe('a _|_ b');
  });
});

describe('insertLink', () => {
  it('makes the selection a link with the address selected', () => {
    const state = at('see [docs] now');
    const next = state.update(insertLink(state)).state;
    expect(next.doc.toString()).toBe('see [docs](https://) now');
    const { from, to } = next.selection.main;
    expect(next.sliceDoc(from, to)).toBe('https://');
  });

  it('leaves the cursor for the text when nothing is selected', () => {
    const state = at('see | now');
    expect(after(state, insertLink(state))).toBe('see [|](https://) now');
  });
});

describe('toggleList', () => {
  it('makes lines a list of the kind, and plain again', () => {
    expect(list('one\ntwo', 'bullet')).toBe('- one\n- two');
    expect(list('- one\n- two', 'bullet')).toBe('one\ntwo');
    expect(list('one\ntwo', 'ordered')).toBe('1. one\n2. two');
    expect(list('one\ntwo', 'task')).toBe('- [ ] one\n- [ ] two');
    expect(list('- [x] one', 'task')).toBe('one');
  });

  it('replaces another kind of marker and keeps indents', () => {
    expect(list('- one\n  - two', 'ordered')).toBe('1. one\n   1. two');
    expect(list('1. one\n2. two', 'task')).toBe('- [ ] one\n- [ ] two');
    expect(list('- [ ] one', 'bullet')).toBe('- one');
  });

  it('leaves blank lines of a longer selection alone, but marks a single empty line', () => {
    expect(list('one\n\ntwo', 'bullet')).toBe('- one\n\n- two');
    expect(list('', 'task')).toBe('- [ ] ');
  });
});

describe('where the cursor is after a block command', () => {
  const heads = (level: number) => (state: EditorState) => setHeading(state, level);
  const lists = (kind: ListKind) => (state: EditorState) => toggleList(state, kind);
  const cases: [string, (state: EditorState) => ReturnType<typeof toggleQuote>, string][] = [
    ['heading 1', heads(1), '# '],
    ['heading 2', heads(2), '## '],
    ['heading 3', heads(3), '### '],
    ['bullet', lists('bullet'), '- '],
    ['ordered', lists('ordered'), '1. '],
    ['task', lists('task'), '- [ ] '],
    ['quote', toggleQuote, '> '],
    ['code block', toggleCodeBlock, '```\n'],
  ];

  it.each(cases)('is behind the mark of a %s, ready to write', (_name, spec, mark) => {
    const end = mark.startsWith('```') ? '\n```' : '';
    for (const [before, then] of [
      ['|', `${mark}|${end}`],
      ['|word', `${mark}|word${end}`],
      ['wo|rd', `${mark}wo|rd${end}`],
      ['word|', `${mark}word|${end}`],
    ] as const) {
      const state = at(before);
      expect(after(state, spec(state)), before).toBe(then);
    }
  });

  it.each(cases)('keeps the words of a %s selected', (_name, spec, mark) => {
    const state = at('[word]');
    const end = mark.startsWith('```') ? '\n```' : '';
    expect(after(state, spec(state))).toBe(`${mark}[word]${end}`);
  });

  it('makes a block of code that is on several lines', () => {
    const state = at('[one\ntwo]');
    const view = { state, dispatch: () => {} };
    let done = '';
    toggleCode({
      ...view,
      dispatch: (tr: { state: EditorState }) => (done = tr.state.doc.toString()),
    } as never);
    expect(done).toBe('```\none\ntwo\n```');
  });
});
