import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './markdownSupport';
import { pasteSpec } from './pasteText';

/** Pastes at `|` (or over what two of them hold), and gives the text with the cursor; null when the editor's own paste does it. */
function paste(marked: string, text: string, html = '', plain = false): string | null {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  const state = EditorState.create({
    doc: marked.replaceAll('|', ''),
    selection: EditorSelection.range(from, last > from ? last - 1 : from),
    extensions: [markdownSupport()],
  });
  const spec = pasteSpec(state, text, html, plain);
  if (!spec) return null;
  const after = state.update(spec).state;
  const doc = after.doc.toString();
  const { head } = after.selection.main;
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

describe('pasting', () => {
  it('puts an address behind the chosen words', () => {
    expect(paste('see |this| now', 'https://x.org/a')).toBe('see [this](https://x.org/a)| now');
    expect(paste('|a] b|', 'https://x.org/a')).toBe('[a\\] b](https://x.org/a)|');
    expect(paste('see | now', 'https://x.org/a')).toBeNull();
    expect(paste('see |this| now', 'two words')).toBeNull();
    expect(paste('see |this| now', 'javascript:alert(1)')).toBeNull();
    expect(paste('|https://a.org|', 'https://x.org/a')).toBeNull();
  });

  it('keeps the form of formatted text, and gives a block lines of its own', () => {
    expect(paste('a | b', 'x', '<b>x</b>')).toBe('a **x**| b');
    expect(paste('one\n|\ntwo', 'T', '<h2>T</h2>')).toBe('one\n\n## T|\n\ntwo');
    expect(paste('one|', 'a\nb', '<ul><li>a</li><li>b</li></ul>')).toBe('one\n\n- a\n- b|');
  });

  it('puts a list in place of an empty item', () => {
    const html = '<ul><li>a</li><li>b</li></ul>';
    expect(paste('- x\n- |', 'a\nb', html)).toBe('- x\n- a\n- b|');
    expect(paste('- x\n  - |', 'a\nb', html)).toBe('- x\n  - a\n  - b|');
  });

  it('is plain in code, and when it is asked for', () => {
    expect(paste('```\n|\n```', '| a\t$& |\r\n  b', '<b>a</b>')).toBe('```\n| a\t$& |\n  b|\n```');
    expect(paste('a |', 'x', '<b>x</b>', true)).toBe('a x|');
    expect(paste('see |this|', 'https://x.org', '', true)).toBe('see https://x.org|');
  });

  it('leaves a cell of a table to the table', () => {
    const state = EditorState.create({
      doc: '| a |\n| - |\n| b |',
      selection: { anchor: 15 },
      extensions: [markdownSupport()],
    });
    expect(pasteSpec(state, 'x', '<b>x</b>', false)).toBeNull();
  });
});
