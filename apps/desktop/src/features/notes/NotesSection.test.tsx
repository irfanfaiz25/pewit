import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, Note } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { NotesSection } from './NotesSection';
import { useNotes } from './useNotes';

const note = (patch: Partial<Note>): Note => ({
  id: 'n1',
  spaceId: 's1',
  title: 'Groceries',
  body: 'milk\neggs',
  pinned: false,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

function makeApi(initial: Note[]) {
  return {
    notesList: vi.fn(() => Promise.resolve(initial)),
    notesCreate: vi.fn(() => Promise.resolve(note({ id: 'new' }))),
    notesUpdate: vi.fn(() => Promise.resolve(note({}))),
    notesSetPinned: vi.fn(() => Promise.resolve(note({}))),
    notesDelete: vi.fn(() => Promise.resolve(note({}))),
    notesRestore: vi.fn(() => Promise.resolve(note({}))),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } as unknown as DataApi;
}

function Harness({ api }: { api: DataApi }) {
  const state = useNotes(api, 's1');
  return <NotesSection state={state} />;
}

async function renderNotes(api: DataApi) {
  render(<Harness api={api} />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
}

describe('NotesSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('lists the notes with a count and a preview', async () => {
    await renderNotes(makeApi([note({})]));
    expect(screen.getByText('1 note')).toBeInTheDocument();
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('milk')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    await renderNotes(makeApi([]));
    expect(screen.getByText('No notes yet. Add one below.')).toBeInTheDocument();
  });

  it('adds a note from the line and clears it', async () => {
    const api = makeApi([]);
    const user = userEvent.setup();
    await renderNotes(api);
    const input = screen.getByRole('textbox', { name: 'Add a note' });
    await user.type(input, 'Call mom{Enter}');
    expect(api.notesCreate).toHaveBeenCalledWith({ spaceId: 's1', title: 'Call mom' });
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('edits a note and saves it with the keyboard', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    const body = screen.getByRole('textbox', { name: 'Note' });
    await user.type(body, ' more');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(api.notesUpdate).toHaveBeenCalledWith('n1', {
      title: 'Groceries',
      body: 'milk\neggs more',
    });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull());
  });

  it('cancels an edit with Escape without saving', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.type(screen.getByRole('textbox', { name: 'Note' }), 'x{Escape}');
    expect(api.notesUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Edit Groceries' })).toBeInTheDocument();
  });

  it('pins a note', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Pin Groceries' }));
    expect(api.notesSetPinned).toHaveBeenCalledWith('n1', true);
  });

  it('deletes a note and offers undo', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Delete Groceries' }));
    expect(screen.queryByText('Groceries', { selector: 'span.block' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(api.notesRestore).toHaveBeenCalledWith('n1');
  });

  it('shows a clear message when saving fails', async () => {
    const api = makeApi([]);
    (api.notesCreate as ReturnType<typeof vi.fn>).mockRejectedValue({
      code: 'invalid',
      field: 'title',
      reason: 'too_long',
    });
    const user = userEvent.setup();
    await renderNotes(api);
    await user.type(screen.getByRole('textbox', { name: 'Add a note' }), 'x{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('That is too long.');
  });
});
