import { undo } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorView, runScopeHandlers } from '@codemirror/view';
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
    top: 200,
    bottom: 218,
  });
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |';

function setup(text: string, cursor?: number) {
  render(
    <MarkdownEditor
      initialText={text}
      onChange={() => {}}
      label="Document text"
      taskLabel="Mark task"
      linkHint="Cmd+click"
      onOpenLink={() => {}}
    />,
  );
  const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Document text' }));
  if (!view) throw new Error('no editor');
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: cursor ?? 0 } });
  });
  return view;
}

function press(view: EditorView, key: string, shiftKey = false) {
  let handled = false;
  act(() => {
    handled = runScopeHandlers(view, new KeyboardEvent('keydown', { key, shiftKey }), 'editor');
  });
  return handled;
}

/** The text of the cell the cursor is in, from the line it is on. */
function cursorCell(view: EditorView) {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  const after = line.text.slice(head - line.from);
  return `${before.split('|').pop() ?? ''}${after.split('|')[0] ?? ''}`.trim();
}

function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => data[type] ?? '' },
  });
  act(() => {
    view.contentDOM.dispatchEvent(event);
  });
}

describe('table keys', () => {
  it('moves between cells with Tab and Shift+Tab, and adds a row past the last cell', () => {
    const view = setup(TABLE, 2);
    expect(press(view, 'Tab')).toBe(true);
    expect(cursorCell(view)).toBe('b');
    press(view, 'Tab');
    expect(cursorCell(view)).toBe('1');
    press(view, 'Tab', true);
    expect(cursorCell(view)).toBe('b');
    press(view, 'Tab');
    press(view, 'Tab');
    press(view, 'Tab');
    expect(view.state.doc.lines).toBe(4);
    expect(cursorCell(view)).toBe('');
  });

  it('moves down with Enter instead of breaking the table', () => {
    const view = setup(TABLE, 2);
    expect(press(view, 'Enter')).toBe(true);
    expect(cursorCell(view)).toBe('1');
    expect(view.state.doc.toString().startsWith('| a')).toBe(true);
  });

  it('leaves the table with Esc, onto a new line under it', () => {
    const view = setup(TABLE, 2);
    expect(press(view, 'Escape')).toBe(true);
    const head = view.state.selection.main.head;
    expect(head).toBe(view.state.doc.length);
    expect(view.state.doc.lineAt(head).text).toBe('');
  });

  it('leaves Esc alone outside a table, and Tab changes nothing in plain text', () => {
    const view = setup('plain text', 5);
    expect(press(view, 'Tab')).toBe(true);
    expect(view.state.doc.toString()).toBe('plain text');
    expect(press(view, 'Escape')).toBe(false);
  });
});

describe('typing in a table', () => {
  it('writes a typed pipe as an escaped one, so it stays text', () => {
    const view = setup(TABLE, 3);
    // Run the input handlers the way typing does.
    const handlers = view.state.facet(EditorView.inputHandler);
    let done = false;
    act(() => {
      done = handlers.some((handler) => handler(view, 3, 3, '|', () => view.state.update({})));
    });
    expect(done).toBe(true);
    expect(view.state.doc.line(1).text).toBe('| a\\| | b |');
    expect(view.state.selection.main.head).toBe(5);
  });

  it('does not escape a pipe outside a table', () => {
    const view = setup('text', 4);
    const handlers = view.state.facet(EditorView.inputHandler);
    const done = handlers.some((handler) => handler(view, 4, 4, '|', () => view.state.update({})));
    expect(done).toBe(false);
  });

  it('lines the table up once the cursor leaves it', async () => {
    const view = setup('| a | b |\n|---|---|\n| long cell | 2 |\n\nafter', 2);
    act(() => {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    });
    await act(async () => {
      await Promise.resolve();
    });
    const lines = view.state.doc.toString().split('\n');
    expect(lines[0]).toBe('| a         | b   |');
    expect(lines[2]).toBe('| long cell | 2   |');
    expect(lines.at(-1)).toBe('after');
  });
});

describe('pasting a table', () => {
  it('turns cells copied from a spreadsheet into a table; undo gives the plain text back', () => {
    const view = setup('Intro\n\n', 7);
    paste(view, { 'text/plain': 'Name\tAge\nAna\t30' });
    const text = view.state.doc.toString();
    expect(text).toContain('| Name | Age |');
    expect(text).toContain('| Ana  | 30  |');
    act(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe('Intro\n\nName\tAge\nAna\t30');
    act(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe('Intro\n\n');
  });

  it('reads the text of an HTML table, never its markup', () => {
    const view = setup('', 0);
    paste(view, {
      'text/plain': 'x y\n1 2',
      'text/html':
        '<table><tr><th>x</th><th><b onclick="evil()">y</b></th></tr><tr><td>1</td><td>2|3</td></tr></table>',
    });
    const text = view.state.doc.toString();
    expect(text).toContain('| x   | y    |');
    expect(text).toContain('| 1   | 2\\|3 |');
    expect(text).not.toContain('onclick');
  });

  it('pastes plain text as it is', () => {
    const view = setup('', 0);
    paste(view, { 'text/plain': 'just words\tand a tab' });
    expect(view.state.doc.toString()).toBe('just words\tand a tab');
  });
});

describe('a table shown as a grid', () => {
  it('puts the cursor in the clicked cell', () => {
    const view = setup(`Intro\n\n${TABLE}\n\nend`, 0);
    const cell = view.dom.querySelector<HTMLElement>('[data-row="1"][data-col="1"]');
    if (!cell) throw new Error('no grid');
    act(() => {
      fireEvent.mouseDown(cell);
    });
    expect(cursorCell(view)).toBe('2');
  });
});

describe('the table bar', () => {
  const bar = () => screen.queryByRole('toolbar', { name: 'Table' });

  it('shows while the cursor is in a table, and not elsewhere', () => {
    const view = setup(`${TABLE}\n\nafter`, 2);
    expect(bar()).toBeInTheDocument();
    act(() => {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    });
    expect(bar()).toBeNull();
  });

  it('adds a column, aligns it and shows the alignment as pressed', async () => {
    const view = setup(TABLE, 2);
    await userEvent.click(screen.getByRole('button', { name: 'Insert column right' }));
    expect(view.state.doc.line(1).text.split('|')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Align column center' }));
    expect(view.state.doc.line(2).text).toContain(':---:');
    expect(screen.getByRole('button', { name: 'Align column center' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(view.hasFocus).toBe(true);
  });

  it('deletes the table', async () => {
    const view = setup(`${TABLE}\n\nafter`, 2);
    await userEvent.click(screen.getByRole('button', { name: 'Delete table' }));
    expect(view.state.doc.toString()).not.toContain('|');
    expect(bar()).toBeNull();
  });

  it('takes the focus with Alt+F10 and gives it back with Esc', () => {
    const view = setup(TABLE, 2);
    act(() => {
      fireEvent.keyDown(view.contentDOM, { key: 'F10', altKey: true });
    });
    expect(screen.getByRole('button', { name: 'Insert row above' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Insert row above' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByRole('button', { name: 'Insert row below' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Insert row below' }), { key: 'Escape' });
    expect(view.hasFocus).toBe(true);
    expect(bar()).toBeInTheDocument();
  });
});
