import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { EditorToolbar } from './EditorToolbar';
import { bulletList, toggleBold } from './formatting';
import type { EditorControl } from './MarkdownEditor';

function control() {
  const ref = createRef<EditorControl>() as { current: EditorControl | null };
  ref.current = { run: vi.fn(() => true), selectedText: () => '', focus: vi.fn() };
  return ref;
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
  });

  it('runs the command of the pressed button on the editor', async () => {
    const editor = control();
    render(<EditorToolbar editor={editor} />);
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    await userEvent.click(screen.getByRole('button', { name: 'Bulleted list' }));
    expect(editor.current?.run).toHaveBeenNthCalledWith(1, toggleBold);
    expect(editor.current?.run).toHaveBeenNthCalledWith(2, bulletList);
  });

  it('is one Tab stop; the arrow keys move between the buttons', async () => {
    const user = userEvent.setup();
    render(<EditorToolbar editor={control()} />);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Task list' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus();
  });
});
