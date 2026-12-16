import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Note } from '@/lib/ipc/data';
import { PoppedNoteView } from './PoppedNoteView';
import type { PoppedNote } from './usePoppedNote';

// jsdom has no layout; CodeMirror measures text with these.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

const note: Note = {
  id: 'n1',
  spaceId: 's1',
  title: 'Plan',
  body: 'one',
  pinned: false,
  color: 'sage',
  popped: true,
  createdAt: 0,
  updatedAt: 0,
};

function popped(patch: Partial<PoppedNote> = {}): PoppedNote {
  return {
    note,
    phase: 'ready',
    status: 'saved',
    error: null,
    version: 0,
    onTop: false,
    edit: vi.fn(),
    flush: vi.fn(() => Promise.resolve(true)),
    setColor: vi.fn(),
    setOnTop: vi.fn(),
    putBack: vi.fn(() => Promise.resolve()),
    ...patch,
  };
}

describe('PoppedNoteView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the note in its colour with its title, text and toolbar', () => {
    const { container } = render(<PoppedNoteView popped={popped()} onOpenLink={() => {}} />);
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Plan');
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('one');
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
    expect(container.querySelector('main')).toHaveAttribute('data-color', 'sage');
  });

  it('edits the title, pins the window and puts the note back', async () => {
    const state = popped();
    const user = userEvent.setup();
    render(<PoppedNoteView popped={state} onOpenLink={() => {}} />);
    await user.type(screen.getByRole('textbox', { name: 'Title' }), ' B');
    expect(state.edit).toHaveBeenLastCalledWith({ title: 'Plan B' });
    await user.click(screen.getByRole('button', { name: 'Keep on top of other windows' }));
    expect(state.setOnTop).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'More for this note' }));
    await user.click(screen.getByRole('menuitem', { name: 'Put back in the list' }));
    expect(state.putBack).toHaveBeenCalled();
  });

  it('says when the note is gone or a save failed', () => {
    const { rerender } = render(
      <PoppedNoteView popped={popped({ phase: 'gone', note: null })} onOpenLink={() => {}} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This note was deleted or put back.');
    rerender(
      <PoppedNoteView
        popped={popped({ status: 'error', error: { code: 'storage' } })}
        onOpenLink={() => {}}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
  });
});
