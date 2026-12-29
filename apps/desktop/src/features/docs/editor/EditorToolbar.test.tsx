import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { COMMANDS } from './commands';
import { EditorToolbar, groupsThatFit, TOOL_GROUPS } from './EditorToolbar';
import type { EditorControl } from './MarkdownEditor';
import { markdownSupport } from './markdownSupport';

function control(state: EditorState | null = null) {
  const ref = createRef<EditorControl>() as { current: EditorControl | null };
  ref.current = {
    run: vi.fn(() => true),
    selectedText: () => '',
    focus: vi.fn(),
    find: vi.fn(),
    state: () => state,
    subscribe: () => () => {},
  };
  return ref;
}

function parsed(doc: string, cursor: number) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

describe('EditorToolbar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('names each button and gives its keys', () => {
    render(<EditorToolbar editor={control()} />);
    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold).toHaveAttribute('aria-keyshortcuts', 'Meta+B');
    expect(bold).toHaveAttribute('title', 'Bold (⌘B)');
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
    for (const name of [
      'Text style',
      'Strikethrough',
      'Code',
      'Quote',
      'Code block',
      'Divider',
      'Table',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('runs the command of the pressed button on the editor', async () => {
    const editor = control();
    render(<EditorToolbar editor={editor} />);
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    await userEvent.click(screen.getByRole('button', { name: 'Bulleted list' }));
    expect(editor.current?.run).toHaveBeenNthCalledWith(1, COMMANDS.bold.run);
    expect(editor.current?.run).toHaveBeenNthCalledWith(2, COMMANDS.bullet.run);
  });

  it('asks for the size of a new table, then inserts it', async () => {
    const editor = control();
    const user = userEvent.setup();
    render(<EditorToolbar editor={editor} />);
    const button = screen.getByRole('button', { name: 'Table' });
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const picker = screen.getByRole('slider', { name: 'Table size' });
    expect(picker).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowRight}{Enter}');
    expect(screen.queryByRole('slider')).toBeNull();
    // The command runs on the editor: an empty doc gets a 5-column table with 3 body rows.
    const run = vi.mocked(editor.current?.run);
    expect(run).toHaveBeenCalledTimes(1);
    const command = run?.mock.calls[0]?.[0];
    const dispatch = vi.fn();
    command?.({ state: EditorState.create({ doc: '' }), dispatch } as never);
    const insert = dispatch.mock.calls[0]?.[0]?.changes?.insert as string;
    expect(insert.split('\n')).toHaveLength(5);
    expect(insert.split('\n')[1]).toBe('| --- | --- | --- | --- | --- |');
  });

  it('closes the size picker with Esc and gives the focus back to the text', async () => {
    const editor = control();
    const user = userEvent.setup();
    render(<EditorToolbar editor={editor} />);
    await user.click(screen.getByRole('button', { name: 'Table' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('slider')).toBeNull();
    expect(editor.current?.run).not.toHaveBeenCalled();
    expect(editor.current?.focus).toHaveBeenCalled();
  });

  it('picks a heading from the text style menu', async () => {
    const editor = control();
    render(<EditorToolbar editor={editor} />);
    await userEvent.click(screen.getByRole('button', { name: 'Text style' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Heading 2/ }));
    expect(editor.current?.run).toHaveBeenCalledWith(COMMANDS.h2.run);
  });

  it('shows the styles that are on where the cursor is', () => {
    render(<EditorToolbar editor={control(parsed('## a **bold** b', 8))} />);
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Text style' })).toHaveAttribute(
      'title',
      'Text style: Heading 2',
    );
  });

  it('is one Tab stop; the arrow keys move between the buttons', async () => {
    const user = userEvent.setup();
    render(<EditorToolbar editor={control()} />);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Text style' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Table' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Table' })).not.toHaveFocus();
  });
});

describe('folding groups when the editor is narrow', () => {
  it('shows every group when there is room', () => {
    expect(groupsThatFit(TOOL_GROUPS, 1000, 28)).toBe(TOOL_GROUPS.length);
  });

  it('folds groups from the end, down to the text style alone', () => {
    const fewer = groupsThatFit(TOOL_GROUPS, 300, 24);
    expect(fewer).toBeLessThan(TOOL_GROUPS.length);
    expect(fewer).toBeGreaterThanOrEqual(2);
    expect(groupsThatFit(TOOL_GROUPS, 180, 24)).toBe(2);
    expect(groupsThatFit(TOOL_GROUPS, 100, 24)).toBe(1);
  });
});
