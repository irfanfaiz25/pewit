import { EditorView } from '@codemirror/view';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import NoteBodyEditor from './NoteBodyEditor';

// jsdom has no layout; CodeMirror measures text with these.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

describe('NoteBodyEditor', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  function setup(text: string) {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    render(<NoteBodyEditor initialText={text} onChange={onChange} onSubmit={onSubmit} />);
    const area = screen.getByRole('textbox', { name: 'Note' });
    const view = EditorView.findFromDOM(area);
    if (!view) throw new Error('no editor');
    return { area, view, onChange, onSubmit };
  }

  it('is the named note text, and does not take the focus from the title', () => {
    const { view } = setup('milk');
    expect(view.hasFocus).toBe(false);
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
  });

  it('formats the selection from the toolbar', async () => {
    const { view, onChange } = setup('milk\neggs');
    view.dispatch({ selection: { anchor: 0, head: 9 } });
    await userEvent.click(screen.getByRole('button', { name: 'Task list' }));
    expect(onChange).toHaveBeenLastCalledWith('- [ ] milk\n- [ ] eggs');
  });

  it('saves on Cmd+Enter', () => {
    const { area, onSubmit } = setup('milk');
    fireEvent.keyDown(area, { key: 'Enter', keyCode: 13, ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('asks for a taller writing area with the toggle', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <NoteBodyEditor
        initialText="x"
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        onToggleRoomy={onToggle}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Make the writing area taller' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(
      <NoteBodyEditor
        initialText="x"
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        roomy
        onToggleRoomy={onToggle}
      />,
    );
    expect(screen.getByRole('button', { name: 'Back to the normal height' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
