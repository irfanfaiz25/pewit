import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { insertLink, toggleInline, toggleList, type ListKind } from './formatting';

/** A state with `|` as the cursor, or `[` `]` around the selection. */
function at(text: string): EditorState {
  const start = text.indexOf('[') >= 0 ? text.indexOf('[') : text.indexOf('|');
  if (text.includes('|')) {
    return EditorState.create({
      doc: text.replace('|', ''),
      selection: EditorSelection.cursor(start),
    });
  }
  const end = text.indexOf(']') - 1;
  return EditorState.create({
    doc: text.replace('[', '').replace(']', ''),
    selection: EditorSelection.range(start, end),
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
    expect(list('- one\n  - two', 'ordered')).toBe('1. one\n  2. two');
    expect(list('1. one\n2. two', 'task')).toBe('- [ ] one\n- [ ] two');
    expect(list('- [ ] one', 'bullet')).toBe('- one');
  });

  it('leaves blank lines of a longer selection alone, but marks a single empty line', () => {
    expect(list('one\n\ntwo', 'bullet')).toBe('- one\n\n- two');
    expect(list('', 'task')).toBe('- [ ] ');
  });
});
