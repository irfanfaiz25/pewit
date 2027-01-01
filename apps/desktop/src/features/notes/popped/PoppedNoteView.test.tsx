import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Note } from '@/lib/ipc/data';
import { PoppedNoteView } from './PoppedNoteView';
import { quietPrivacy, quietSecrets } from '../testing';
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
  private: false,
  secrets: [],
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
    privacy: quietPrivacy(),
    secrets: quietSecrets(),
    setOnTop: vi.fn(),
    putBack: vi.fn(() => Promise.resolve()),
    startNew: vi.fn(() => Promise.resolve()),
    newProblem: null,
    dismissNewProblem: vi.fn(),
    ...patch,
  };
}

describe('PoppedNoteView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is made private from its menu, shows a lock, and asks about a link', async () => {
    const set = vi.fn();
    const removeLink = vi.fn();
    const hidden = { ...note, private: true };
    const view = render(
      <PoppedNoteView
        popped={popped({
          privacy: quietPrivacy({ set, removeLink, asking: { note, failed: false } }),
        })}
        onOpenLink={() => {}}
        onStartDrag={() => {}}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Remove the link and make it private' }));
    expect(removeLink).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'More for this note' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make private' }));
    expect(set).toHaveBeenCalledWith(note, true);

    view.rerender(
      <PoppedNoteView
        popped={popped({ note: hidden })}
        onOpenLink={() => {}}
        onStartDrag={() => {}}
      />,
    );
    expect(screen.getByText('Private')).toBeInTheDocument();
  });

  it('shows the note in its colour with its title, text and toolbar', () => {
    const { container } = render(
      <PoppedNoteView popped={popped()} onOpenLink={() => {}} onStartDrag={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Rename “Plan”' })).toHaveTextContent('Plan');
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('one');
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
    expect(container.querySelector('main')).toHaveAttribute('data-color', 'sage');
  });

  it('edits the title, pins the window and puts the note back', async () => {
    const state = popped();
    const user = userEvent.setup();
    render(<PoppedNoteView popped={state} onOpenLink={() => {}} onStartDrag={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Rename “Plan”' }));
    const field = screen.getByRole('textbox', { name: 'Title' });
    expect(field).toHaveFocus();
    await user.type(field, '{End} B');
    expect(state.edit).toHaveBeenLastCalledWith({ title: 'Plan B' });
    await user.click(screen.getByRole('button', { name: 'Keep on top of other windows' }));
    expect(state.setOnTop).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'More for this note' }));
    await user.click(screen.getByRole('menuitem', { name: 'Put back in the list' }));
    expect(state.putBack).toHaveBeenCalled();
  });

  it('starts a new note with the button and with ⌘N, once for a held key', async () => {
    const state = popped();
    const user = userEvent.setup();
    render(<PoppedNoteView popped={state} onOpenLink={() => {}} onStartDrag={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'New note' }));
    expect(state.startNew).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note' }), { key: 'n', metaKey: true });
    fireEvent.keyDown(window, { key: 'n', metaKey: true, repeat: true });
    fireEvent.keyDown(window, { key: 'N', metaKey: true, shiftKey: true });
    expect(state.startNew).toHaveBeenCalledTimes(2);
  });

  it('offers this place when three notes are out', async () => {
    const state = popped({ newProblem: 'full' });
    const user = userEvent.setup();
    render(<PoppedNoteView popped={state} onOpenLink={() => {}} onStartDrag={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('3 notes are out already.');
    await user.click(
      screen.getByRole('button', { name: 'Save this one to the list and start a new one here' }),
    );
    expect(state.startNew).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'Close this message' }));
    expect(state.dismissNewProblem).toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveFocus();
  });

  it('says when the note is gone or a save failed', () => {
    const { rerender } = render(
      <PoppedNoteView
        popped={popped({ phase: 'gone', note: null })}
        onOpenLink={() => {}}
        onStartDrag={() => {}}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This note was deleted or put back.');
    rerender(
      <PoppedNoteView
        popped={popped({ status: 'error', error: { code: 'storage' } })}
        onOpenLink={() => {}}
        onStartDrag={() => {}}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
  });

  it('leaves the rest of the title row to move the window', () => {
    const { container } = render(
      <PoppedNoteView popped={popped()} onOpenLink={() => {}} onStartDrag={() => {}} />,
    );
    const header = container.querySelector('header');
    expect(header).toHaveAttribute('data-tauri-drag-region');
    // The title is not a full-width field; a free strip beside it drags.
    expect(header?.querySelector('input')).toBeNull();
    expect(header?.querySelectorAll('[data-tauri-drag-region]').length).toBeGreaterThanOrEqual(1);
  });

  it('drags the window when a press on the title moves, and edits it on a click', () => {
    const onStartDrag = vi.fn();
    render(<PoppedNoteView popped={popped()} onOpenLink={() => {}} onStartDrag={onStartDrag} />);
    const title = screen.getByRole('button', { name: 'Rename “Plan”' });
    fireEvent.pointerDown(title, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(title, { clientX: 12, clientY: 11 });
    expect(onStartDrag).not.toHaveBeenCalled();
    fireEvent.pointerMove(title, { clientX: 20, clientY: 10 });
    expect(onStartDrag).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(title);
    fireEvent.click(title);
    // The press that moved the window does not start editing.
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    fireEvent.pointerDown(title, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(title);
    fireEvent.click(title);
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    expect(onStartDrag).toHaveBeenCalledTimes(1);
  });

  it('puts the title back with Esc and goes to the text with Enter', async () => {
    const state = popped();
    const user = userEvent.setup();
    render(<PoppedNoteView popped={state} onOpenLink={() => {}} onStartDrag={() => {}} />);
    // The title is a Tab stop (before the pin and the menu); here it is focused directly.
    act(() => screen.getByRole('button', { name: 'Rename “Plan”' }).focus());
    await user.keyboard('{Enter}');
    await user.keyboard('{End}X');
    expect(state.edit).toHaveBeenLastCalledWith({ title: 'PlanX' });
    await user.keyboard('{Escape}');
    expect(state.edit).toHaveBeenLastCalledWith({ title: 'Plan' });
    expect(screen.getByRole('button', { name: 'Rename “Plan”' })).toHaveFocus();
    await user.keyboard('{Enter}{Enter}');
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveFocus();
  });
});
