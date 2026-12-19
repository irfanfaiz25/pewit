import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { MarkdownEditor } from './MarkdownEditor';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  vi.spyOn(EditorView.prototype, 'coordsAtPos').mockReturnValue({
    left: 40,
    right: 48,
    top: 100,
    bottom: 118,
  });
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

function setup(text = '') {
  const onOuterKey = vi.fn();
  render(
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div onKeyDown={onOuterKey}>
      <MarkdownEditor
        initialText={text}
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />
    </div>,
  );
  const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Document text' }));
  if (!view) throw new Error('no editor');
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  return { view, onOuterKey };
}

/** Types text at the cursor the way a key press does. */
function type(view: EditorView, text: string) {
  for (const char of text) {
    act(() => {
      const at = view.state.selection.main.head;
      view.dispatch({
        changes: { from: at, insert: char },
        selection: { anchor: at + 1 },
        userEvent: 'input.type',
      });
    });
  }
}

const menu = () => screen.queryByRole('listbox', { name: 'Insert a block' });

describe('the / menu', () => {
  it('opens with every block when / starts a line', () => {
    const { view } = setup();
    type(view, '/');
    expect(menu()).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(11);
    expect(view.contentDOM).toHaveAttribute('aria-expanded', 'true');
    expect(view.contentDOM.getAttribute('aria-activedescendant')).toBeTruthy();
  });

  it('filters as you type, in either language, and Enter makes the block', () => {
    const { view } = setup();
    type(view, '/judul');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Heading 1⌥⌘1',
      'Heading 2⌥⌘2',
      'Heading 3⌥⌘3',
    ]);
    fireEvent.keyDown(view.contentDOM, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Heading 2/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(view.contentDOM, { key: 'Enter' });
    expect(view.state.doc.toString()).toBe('## ');
    expect(menu()).toBeNull();
  });

  it('closes on Esc and leaves the / typed, without the Esc reaching the note', () => {
    const { view, onOuterKey } = setup();
    type(view, '/');
    fireEvent.keyDown(view.contentDOM, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(view.state.doc.toString()).toBe('/');
    expect(onOuterKey).not.toHaveBeenCalled();
    expect(view.contentDOM).not.toHaveAttribute('aria-expanded');
  });

  it('closes after a space and says when nothing matches', () => {
    const { view } = setup();
    type(view, '/zzz');
    expect(screen.getByRole('option')).toHaveTextContent('No matches');
    type(view, ' ');
    expect(menu()).toBeNull();
    expect(view.state.doc.toString()).toBe('/zzz ');
  });

  it('does not open inside a word', () => {
    const { view } = setup('and');
    type(view, '/or');
    expect(menu()).toBeNull();
  });

  it('asks for the table size, then inserts that table', async () => {
    const { view } = setup('Intro\n\n');
    type(view, '/tab');
    await userEvent.click(screen.getByRole('option', { name: /Table/ }));
    expect(view.state.doc.toString()).toBe('Intro\n\n');
    const picker = screen.getByRole('slider', { name: 'Table size' });
    expect(picker).toHaveFocus();
    expect(picker).toHaveAttribute('aria-valuetext', '3 columns, 3 rows');
    fireEvent.keyDown(picker, { key: 'ArrowRight' });
    fireEvent.keyDown(picker, { key: 'Enter' });
    expect(screen.queryByRole('slider')).toBeNull();
    const text = view.state.doc.toString();
    expect(text).toContain('| --- | --- | --- | --- |');
    // A header row and two body rows.
    expect(text.trim().split('\n')).toHaveLength(2 + 4);
    expect(text).not.toContain('/tab');
    expect(view.hasFocus).toBe(true);
  });

  it('leaves the text as it was when the size picker is closed', async () => {
    const { view } = setup('Intro\n\n');
    type(view, '/table');
    fireEvent.keyDown(view.contentDOM, { key: 'Enter' });
    const picker = screen.getByRole('slider', { name: 'Table size' });
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(screen.queryByRole('slider')).toBeNull();
    expect(view.state.doc.toString()).toBe('Intro\n\n');
  });
});
