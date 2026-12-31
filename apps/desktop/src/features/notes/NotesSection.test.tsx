import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, Doc, Note, Space } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { fakeReminders, reminder } from '@/features/reminders/testing';
import type { RemindersState } from '@/features/reminders/useReminders';
import { NotesSection } from './NotesSection';
import { useNotes } from './useNotes';
import type { NoteBodyEditorProps } from './NoteBodyEditor';

// The real body editor (CodeMirror, tested in NoteBodyEditor.test.tsx) is swapped for a plain text
// area with the same name, keys and control, so these tests stay about the note list.
vi.mock('./NoteBodyEditor', async () => {
  const { useImperativeHandle, useRef } = await import('react');
  function Stub({ initialText, onChange, onSubmit, control }: NoteBodyEditorProps) {
    const area = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(control, () => ({
      run: () => false,
      selectedText: () => {
        const node = area.current;
        return node ? node.value.slice(node.selectionStart, node.selectionEnd) : '';
      },
      focus: () => area.current?.focus(),
      find: () => {},
      state: () => null,
      subscribe: () => () => {},
    }));
    return (
      <textarea
        ref={area}
        aria-label="Note"
        defaultValue={initialText}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.metaKey) {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
    );
  }
  return { default: Stub };
});

const note = (patch: Partial<Note>): Note => ({
  id: 'n1',
  spaceId: 's1',
  title: 'Groceries',
  body: 'milk\neggs',
  pinned: false,
  color: 'none',
  popped: false,
  private: false,
  secrets: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

const doc: Doc = {
  id: 'd1',
  spaceId: 's1',
  title: 'Groceries',
  path: 'Work/groceries.md',
  contentHash: 'h',
  createdAt: 0,
  updatedAt: 0,
};

const SPACES = [
  { id: 's1', name: 'Work', color: 'sage', position: 0, archived: false },
  { id: 's2', name: 'Home', color: 'clay', position: 1, archived: false },
] as unknown as Space[];

function makeApi(initial: Note[]) {
  return {
    notesList: vi.fn(() => Promise.resolve(initial)),
    notesCreate: vi.fn(() => Promise.resolve(note({ id: 'new' }))),
    notesUpdate: vi.fn(() => Promise.resolve(note({}))),
    notesSetPinned: vi.fn(() => Promise.resolve(note({}))),
    notesSetColor: vi.fn(() => Promise.resolve(note({}))),
    notesSetPrivate: vi.fn(() => Promise.resolve(note({ private: true }))),
    notesDelete: vi.fn(() => Promise.resolve(note({}))),
    notesRestore: vi.fn(() => Promise.resolve(note({}))),
    notesPromote: vi.fn(() => Promise.resolve({ note: note({}), doc: doc })),
    notesUnpromote: vi.fn(() => Promise.resolve(note({}))),
    notesPopOut: vi.fn(() => Promise.resolve(note({ popped: true }))),
    notesPopIn: vi.fn(() => Promise.resolve(note({}))),
    docsOpen: vi.fn(() => Promise.resolve()),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } as unknown as DataApi;
}

interface HarnessProps {
  api: DataApi;
  onMakeTasks?: (text: string) => void;
  reminders?: RemindersState;
}

function Harness({ api, onMakeTasks, reminders = fakeReminders() }: HarnessProps) {
  const state = useNotes(api, 's1');
  return (
    <NotesSection
      state={state}
      reminders={reminders}
      spaces={SPACES}
      now={{ date: '2026-12-16', time: '08:00' }}
      onMakeTasks={onMakeTasks}
    />
  );
}

async function renderNotes(api: DataApi, onMakeTasks?: (text: string) => void) {
  const view = render(<Harness api={api} onMakeTasks={onMakeTasks} />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  return view;
}

describe('NotesSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('lists the notes with a preview', async () => {
    await renderNotes(makeApi([note({})]));
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText(/^milk/)).toBeInTheDocument();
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
    const body = await screen.findByRole('textbox', { name: 'Note' });
    await user.type(body, ' more');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(api.notesUpdate).toHaveBeenCalledWith('n1', {
      title: 'Groceries',
      body: 'milk\neggs more',
    });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull());
  });

  it('keeps what was written on Escape, says so, and gives the old words back (D-182)', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.type(await screen.findByRole('textbox', { name: 'Note' }), 'x{Escape}');
    expect(api.notesUpdate).toHaveBeenLastCalledWith('n1', {
      title: 'Groceries',
      body: 'milk\neggsx',
    });
    expect(await screen.findByRole('button', { name: 'Edit Groceries' })).toHaveFocus();
    expect(screen.getByText('Saved “Groceries”')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(api.notesUpdate).toHaveBeenLastCalledWith('n1', {
      title: 'Groceries',
      body: 'milk\neggs',
    });
    expect(screen.queryByText('Saved “Groceries”')).toBeNull();
  });

  it('saves nothing and offers nothing when nothing was written', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.type(await screen.findByRole('textbox', { name: 'Note' }), '{Escape}');
    expect(await screen.findByRole('button', { name: 'Edit Groceries' })).toBeInTheDocument();
    expect(api.notesUpdate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('keeps the note when another one is opened, and when the list goes away', async () => {
    const api = makeApi([note({}), note({ id: 'n2', title: 'Plan', body: 'one' })]);
    const user = userEvent.setup();
    const { unmount } = await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.type(await screen.findByRole('textbox', { name: 'Note' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Edit Plan' }));
    await waitFor(() =>
      expect(api.notesUpdate).toHaveBeenLastCalledWith('n1', {
        title: 'Groceries',
        body: 'milk\neggsx',
      }),
    );
    expect(screen.getAllByRole('textbox', { name: 'Note' })).toHaveLength(1);
    await user.type(screen.getByRole('textbox', { name: 'Note' }), 'y');
    unmount();
    await waitFor(() =>
      expect(api.notesUpdate).toHaveBeenLastCalledWith('n2', { title: 'Plan', body: 'oney' }),
    );
  });

  it('deletes a note that is left without a word, with its old words behind Undo', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.clear(await screen.findByRole('textbox', { name: 'Note' }));
    await user.clear(screen.getByRole('textbox', { name: 'Title' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(api.notesDelete).toHaveBeenCalledWith('n1'));
    expect(api.notesUpdate).toHaveBeenLastCalledWith('n1', {
      title: 'Groceries',
      body: 'milk\neggs',
    });
    expect(api.notesUpdate).not.toHaveBeenCalledWith('n1', { title: '', body: '' });
  });

  it('stays open and says why while its reminder misses a day', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.click(screen.getByRole('button', { name: 'Add a reminder' }));
    await user.clear(screen.getByLabelText('Reminder date'));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('alert')).toHaveTextContent('needs a day and a time');
    await user.click(screen.getByRole('button', { name: 'Remove reminder' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: 'Edit Groceries' })).toBeInTheDocument();
  });

  it('never stores a reminder nobody touched here: it may be done or moved since (21L)', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    const target = { kind: 'note' as const, id: 'n1' };
    const before = fakeReminders([reminder({ target })]);
    const view = render(<Harness api={api} reminders={before} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Groceries' }));
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-12-17');
    const moved = fakeReminders([reminder({ target, date: '2026-12-20' })]);
    view.rerender(<Harness api={api} reminders={moved} />);
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-12-20');
    const none = fakeReminders();
    view.rerender(<Harness api={api} reminders={none} />);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('button', { name: 'Edit Groceries' });
    for (const { saveFor } of [before, moved, none]) expect(saveFor).not.toHaveBeenCalled();
    // One that was changed here is.
    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.click(screen.getByRole('button', { name: 'Add a reminder' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(none.saveFor).toHaveBeenCalledTimes(1));
  });

  it('keeps an open note where it is while it is written in (21L)', async () => {
    const list = [
      note({}),
      note({ id: 'n2', title: 'Meeting' }),
      note({ id: 'n3', title: 'Third' }),
    ];
    const api = makeApi(list);
    let changed = () => {};
    vi.mocked(api.onChanged).mockImplementation((heard) => {
      changed = heard as () => void;
      return Promise.resolve(() => {});
    });
    const user = userEvent.setup();
    await renderNotes(api);
    const names = () =>
      within(screen.getByRole('list', { name: 'Notes' }))
        .getAllByRole('listitem')
        .map((item) => (item.querySelector('input') ? 'open' : item.textContent?.slice(0, 5)));
    await user.click(screen.getByRole('button', { name: 'Edit Third' }));
    const where = names();
    expect(where[2]).toBe('open');
    vi.mocked(api.notesList).mockResolvedValue([list[2], list[0], list[1]] as Note[]);
    act(() => changed());
    await waitFor(() => expect(vi.mocked(api.notesList).mock.calls.length).toBeGreaterThan(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(names()).toEqual(where);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(names()[0]).toBe('Third'));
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
    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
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

  describe('turning a note into a doc', () => {
    it('promotes the note, takes it off the list at once and says where it went', async () => {
      const api = makeApi([note({})]);
      await renderNotes(api);
      await userEvent.click(screen.getByRole('button', { name: 'More for Groceries' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Turn into a doc' }));
      expect(api.notesPromote).toHaveBeenCalledWith('n1');
      expect(screen.queryByText('milk')).toBeNull();
      expect(await screen.findByText('Moved “Groceries” to Docs')).toBeInTheDocument();
    });

    it('opens the new doc from the offer, and the offer goes', async () => {
      const api = makeApi([note({})]);
      await renderNotes(api);
      await userEvent.click(screen.getByRole('button', { name: 'More for Groceries' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Turn into a doc' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Open' }));
      expect(api.docsOpen).toHaveBeenCalledWith('d1');
      expect(screen.queryByText('Moved “Groceries” to Docs')).toBeNull();
    });

    it('undoes the move in one step with the ids of both', async () => {
      const api = makeApi([note({})]);
      await renderNotes(api);
      await userEvent.click(screen.getByRole('button', { name: 'More for Groceries' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Turn into a doc' }));
      const offer = (await screen.findByText('Moved “Groceries” to Docs'))
        .parentElement as HTMLElement;
      await userEvent.click(within(offer).getByRole('button', { name: 'Undo' }));
      expect(api.notesUnpromote).toHaveBeenCalledWith('n1', 'd1');
      expect(screen.queryByText('Moved “Groceries” to Docs')).toBeNull();
    });

    it('brings the note back and shows the error when the move failed', async () => {
      const api = makeApi([note({})]);
      vi.mocked(api.notesPromote).mockRejectedValueOnce({ code: 'storage' });
      await renderNotes(api);
      await userEvent.click(screen.getByRole('button', { name: 'More for Groceries' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Turn into a doc' }));
      await waitFor(() => expect(screen.getByText(/^milk/)).toBeInTheDocument());
      expect(screen.queryByText(/Moved/)).toBeNull();
    });
  });
});

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(() => Promise.resolve()) }));

describe('NotesSection links', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('opens a link on Cmd+click or from its button, and edits on a plain click', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    await renderNotes(makeApi([note({ title: 'Brief', body: 'see https://pewit.app/brief' })]));
    const user = userEvent.setup();
    const link = screen.getByText('https://pewit.app/brief');

    await user.keyboard('{Meta>}');
    await user.click(link);
    await user.keyboard('{/Meta}');
    expect(invoke).toHaveBeenLastCalledWith('open_link', { link: 'https://pewit.app/brief' });

    vi.mocked(invoke).mockClear();
    await user.click(screen.getByRole('button', { name: 'Open link: pewit.app/brief' }));
    expect(invoke).toHaveBeenCalledWith('open_link', { link: 'https://pewit.app/brief' });

    await user.click(link);
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
  });

  it('lists several links in a menu', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    await renderNotes(makeApi([note({ title: 'www.a.io', body: 'and https://b.io/x' })]));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Links in “www.a.io”' }));
    await user.click(screen.getByRole('menuitem', { name: 'b.io/x' }));
    expect(invoke).toHaveBeenCalledWith('open_link', { link: 'https://b.io/x' });
  });
});

describe('NotesSection Make tasks from a checklist', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('takes only the checklist of a note when nothing is selected', async () => {
    const api = makeApi([
      note({ title: 'Trip', body: 'Pack light\n- [ ] passport\n- [x] tickets' }),
    ]);
    const onMakeTasks = vi.fn();
    await renderNotes(api, onMakeTasks);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit Trip' }));
    await user.click(screen.getByRole('button', { name: 'Make tasks' }));
    await waitFor(() => expect(onMakeTasks).toHaveBeenCalledWith('- [ ] passport\n- [x] tickets'));
  });
});

describe('NotesSection Make tasks', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('saves the note, then makes tasks from the selected lines or from the whole note', async () => {
    const api = makeApi([note({ title: 'Plan', body: 'intro\n- one\n- two' })]);
    const onMakeTasks = vi.fn();
    await renderNotes(api, onMakeTasks);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit Plan' }));
    const body = (await screen.findByRole('textbox', { name: 'Note' })) as HTMLTextAreaElement;
    body.setSelectionRange(6, body.value.length);
    await user.click(screen.getByRole('button', { name: 'Make tasks' }));
    await waitFor(() => expect(onMakeTasks).toHaveBeenCalledWith('- one\n- two'));
    // Nothing was changed, so nothing is saved.
    expect(api.notesUpdate).not.toHaveBeenCalled();

    // An edit is saved before the tasks are made, so nothing typed is lost.
    await user.click(screen.getByRole('button', { name: 'Edit Plan' }));
    await user.type(screen.getByRole('textbox', { name: 'Title' }), ' B');
    await user.click(screen.getByRole('button', { name: 'Make tasks' }));
    await waitFor(() =>
      expect(api.notesUpdate).toHaveBeenCalledWith('n1', {
        title: 'Plan B',
        body: 'intro\n- one\n- two',
      }),
    );
    await waitFor(() => expect(onMakeTasks).toHaveBeenLastCalledWith('intro\n- one\n- two'));
  });
});

describe('NotesSection colours', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('gives a note a colour from its menu, shown on the card at once', async () => {
    const api = makeApi([note({})]);
    await renderNotes(api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: /Colour/ }));
    expect(screen.getByRole('menuitemradio', { name: 'None' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(screen.getByRole('menuitemradio', { name: 'Sage' }));
    expect(api.notesSetColor).toHaveBeenCalledWith('n1', 'sage');
    const card = screen.getByRole('button', { name: 'Edit Groceries' }).closest('.sheet');
    expect(card).toHaveAttribute('data-color', 'sage');
  });
});

describe('NotesSection pop out', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('pops a note out from its menu or with Cmd+Shift+P', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: /Pop out/ }));
    expect(api.notesPopOut).toHaveBeenCalledWith('n1');

    screen.getByRole('button', { name: 'Edit Groceries' }).focus();
    await user.keyboard('{Meta>}{Shift>}p{/Shift}{/Meta}');
    expect(api.notesPopOut).toHaveBeenCalledTimes(2);
  });

  it('brings a popped note forward instead of editing it here, and puts it back', async () => {
    const api = makeApi([note({ popped: true })]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'Show Groceries (in its own window)' }));
    expect(api.notesPopOut).toHaveBeenCalledWith('n1');
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: 'Put back in the list' }));
    expect(api.notesPopIn).toHaveBeenCalledWith('n1');
  });

  it('says so when three notes are already out', async () => {
    const api = makeApi([note({})]);
    vi.mocked(api.notesPopOut).mockRejectedValue({
      code: 'invalid',
      field: 'popped',
      reason: 'too_many',
    });
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: /Pop out/ }));
    expect(
      await screen.findByText('Up to 3 notes can be out at once. Put one back first.'),
    ).toBeInTheDocument();
  });
});

describe('NotesSection move to a Space', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('moves a note to another Space from its menu, offers Undo, and leaves its own Space out', async () => {
    const api = makeApi([note({})]);
    const user = userEvent.setup();
    await renderNotes(api);
    await user.click(screen.getByRole('button', { name: 'More for Groceries' }));
    await user.click(screen.getByRole('menuitem', { name: /Move to/ }));
    expect(screen.queryByRole('menuitem', { name: 'Work' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Home' }));
    expect(api.notesUpdate).toHaveBeenCalledWith('n1', { spaceId: 's2' });
    await waitFor(() => expect(screen.queryByText('milk')).toBeNull());
    expect(await screen.findByText('Moved “Groceries” to Home')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(api.notesUpdate).toHaveBeenLastCalledWith('n1', { spaceId: 's1' });
  });

  describe('private notes (D-199)', () => {
    const menu = async (user: ReturnType<typeof userEvent.setup>, title: string, item: string) => {
      await user.click(screen.getByRole('button', { name: `More for ${title}` }));
      await user.click(await screen.findByRole('menuitem', { name: item }));
    };

    it('shows its title and that it is private, and not a word of its text', async () => {
      const user = userEvent.setup();
      await renderNotes(
        makeApi([
          note({ private: true }),
          note({ id: 'n2', title: '', body: 'pin 1234 https://bank.example', private: true }),
        ]),
      );
      expect(screen.getAllByText('Private')).toHaveLength(2);
      expect(screen.getByRole('button', { name: 'Edit Groceries, Private' })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/milk|1234|bank/);
      await user.click(screen.getByRole('button', { name: 'More for Untitled note' }));
      expect(await screen.findByRole('menuitem', { name: 'Stop being private' })).toBeVisible();
      expect(screen.queryByRole('menuitem', { name: 'Turn into a doc' })).toBeNull();
    });

    it('is made private from the menu, which can be undone', async () => {
      const user = userEvent.setup();
      const api = makeApi([note({})]);
      await renderNotes(api);
      await menu(user, 'Groceries', 'Make private');
      expect(api.notesSetPrivate).toHaveBeenCalledWith('n1', true, false);
      await user.click(await screen.findByRole('button', { name: 'Undo' }));
      expect(api.notesSetPrivate).toHaveBeenLastCalledWith('n1', false, false);
      expect(screen.queryByText(/^Private now/)).toBeNull();
    });

    it('asks before its link goes, and says so when that did not work', async () => {
      const user = userEvent.setup();
      const api = makeApi([note({})]);
      const set = vi.mocked(api.notesSetPrivate);
      set.mockRejectedValueOnce({ code: 'invalid', field: 'link', reason: 'already_shared' });
      await renderNotes(api);
      await menu(user, 'Groceries', 'Make private');
      set.mockRejectedValueOnce({ code: 'offline' });
      await user.click(
        await screen.findByRole('button', { name: 'Remove the link and make it private' }),
      );
      expect(set).toHaveBeenLastCalledWith('n1', true, true);
      expect(await screen.findByText(/could not be removed/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(set).toHaveBeenCalledTimes(3);
      expect(await screen.findByText(/^Private now/)).toBeInTheDocument();
    });

    it('can be left as it is when it has a link', async () => {
      const user = userEvent.setup();
      const api = makeApi([note({})]);
      vi.mocked(api.notesSetPrivate).mockRejectedValueOnce({
        code: 'invalid',
        field: 'link',
        reason: 'already_shared',
      });
      await renderNotes(api);
      await menu(user, 'Groceries', 'Make private');
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(api.notesSetPrivate).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/has a link/)).toBeNull();
    });

    it('is switched in the open note too', async () => {
      const user = userEvent.setup();
      const api = makeApi([note({})]);
      await renderNotes(api);
      await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
      await user.click(await screen.findByRole('button', { name: 'Private', pressed: false }));
      expect(api.notesSetPrivate).toHaveBeenCalledWith('n1', true, false);
    });
  });
});
