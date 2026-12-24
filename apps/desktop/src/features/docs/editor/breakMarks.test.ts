import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { keymap } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { breakMarksKeymap } from './breakMarks';
import { markdownSupport } from './markdownSupport';

/** The text after Enter with the cursor at `|`, the cursor drawn the same way. */
function enter(text: string): string {
  const view = new EditorView({
    state: EditorState.create({
      doc: text.replace('|', ''),
      selection: EditorSelection.cursor(text.indexOf('|')),
      extensions: [keymap.of(defaultKeymap), markdownSupport(), breakMarksKeymap],
    }),
  });
  ensureSyntaxTree(view.state, view.state.doc.length, 1000);
  runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'Enter' }), 'editor');
  const doc = view.state.doc.toString();
  const head = view.state.selection.main.head;
  view.destroy();
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

describe('Enter inside formatting', () => {
  it('steps past the closing marks at the end of the words', () => {
    expect(enter('**bold|**')).toBe('**bold**\n|');
    expect(enter('a *it|*')).toBe('a *it*\n|');
    expect(enter('~~gone|~~')).toBe('~~gone~~\n|');
    expect(enter('`code|`')).toBe('`code`\n|');
    expect(enter('***both|***')).toBe('***both***\n|');
  });

  it('goes before the opening marks at the start of the words', () => {
    expect(enter('a **|bold**')).toBe('a \n|**bold**');
  });

  it('closes and reopens the marks in the middle', () => {
    expect(enter('**one |two**')).toBe('**one**\n|**two**');
  });

  it('copes with a space typed before the closing marks, and with an empty pair', () => {
    expect(enter('**Title: |**')).toBe('**Title:** \n|');
    expect(enter('text **|**')).toBe('text \n|');
  });

  it('keeps a list going', () => {
    expect(enter('- **item|**')).toBe('- **item**\n- |');
  });

  it('leaves plain text and code blocks alone', () => {
    expect(enter('plain|')).toBe('plain\n|');
    expect(enter('```\n**a|**\n```')).toBe('```\n**a\n|**\n```');
  });
});
