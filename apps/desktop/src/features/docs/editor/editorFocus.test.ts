import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MarkdownMarks } from '@/lib/editorPrefs';
import { caretFocus, TYPING_CLASS } from './caretFocus';
import { liveMarkdown, marksMode } from './liveMarkdown';
import { markdownSupport } from './markdownSupport';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) {
    view.dom.remove();
    view.destroy();
  }
  vi.restoreAllMocks();
});

function editor(doc: string, cursor: number, mode: MarkdownMarks = 'editing') {
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(cursor),
      extensions: [
        markdownSupport(),
        marksMode.of(mode),
        liveMarkdown({ taskLabel: 'Task', linkHint: 'Open' }),
        caretFocus(),
      ],
    }),
  });
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  view.dispatch({});
  views.push(view);
  return view;
}

const press = (view: EditorView, key: string) =>
  runScopeHandlers(view, new KeyboardEvent('keydown', { key }), 'editor');

describe('the cursor stays visible', () => {
  it('shows the cursor while keys reach the text, even when macOS says the page is not focused', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const view = editor('hello', 5);
    view.contentDOM.focus();
    expect(view.dom.classList.contains('cm-focused')).toBe(false);
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(view.dom.classList.contains(TYPING_CLASS)).toBe(true);
  });

  it('hides it again when the text or the window loses the focus', () => {
    const view = editor('hello', 5);
    view.contentDOM.focus();
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(view.dom.classList.contains(TYPING_CLASS)).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(view.dom.classList.contains(TYPING_CLASS)).toBe(false);
  });

  it('does not mark an editor that does not hold the focus', () => {
    const view = editor('hello', 5);
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(view.dom.classList.contains(TYPING_CLASS)).toBe(false);
  });

  it('reads the focus again when the window becomes active', () => {
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const view = editor('hello', 5);
    view.contentDOM.focus();
    view.dispatch({});
    expect(view.dom.classList.contains('cm-focused')).toBe(false);
    focused.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(view.dom.classList.contains('cm-focused')).toBe(true);
  });
});

describe('deleting next to hidden marks in never mode', () => {
  it('Backspace after a bold word takes its last letter, not the closing stars', () => {
    const view = editor('a **bold** b', 10, 'never');
    expect(press(view, 'Backspace')).toBe(true);
    expect(view.state.doc.toString()).toBe('a **bol** b');
    expect(view.state.selection.main.head).toBe(9);
  });

  it('Delete before a bold word takes its first letter, not the opening stars', () => {
    const view = editor('a **bold** b', 2, 'never');
    expect(press(view, 'Delete')).toBe(true);
    expect(view.state.doc.toString()).toBe('a **old** b');
  });

  it('removes the whole span when its last letter goes', () => {
    const view = editor('a **b** c', 7, 'never');
    expect(press(view, 'Backspace')).toBe(true);
    expect(view.state.doc.toString()).toBe('a  c');
    expect(view.state.selection.main.head).toBe(2);
  });

  it('leaves Backspace to the default in editing mode and away from marks', () => {
    expect(press(editor('a **bold** b', 10, 'editing'), 'Backspace')).toBe(false);
    expect(press(editor('plain', 3, 'never'), 'Backspace')).toBe(false);
  });
});
