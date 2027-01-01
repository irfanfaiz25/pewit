import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { errorMessageKey, type DataApi, type Note, type UiError } from '@/lib/ipc/data';
import { leaving } from '@/features/docs/editor/leaving';
import { fakeReminders } from '@/features/reminders/testing';
import NoteBodyEditor from './NoteBodyEditor';
import { NotesSection } from './NotesSection';
import { SHOWN_MS } from './secrets/secretText';
import { useNotes } from './useNotes';
import { useNoteSecrets } from './useNoteSecrets';
import { SecretLines } from './SecretLines';

// jsdom has no layout; CodeMirror measures text with these.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
beforeEach(async () => {
  await i18n.changeLanguage('en');
});

const VALUE = 'hunter2';
const note = (patch: Partial<Note> = {}): Note => ({
  ...{ id: 'n1', spaceId: 's1', title: 'Server', body: `password: ${VALUE}`, pinned: false },
  ...{ color: 'none', popped: false, private: false, secrets: [], createdAt: 0, updatedAt: 0 },
  ...patch,
});

function makeApi(notes: Note[] = [note()]) {
  let away = () => {};
  const api = {
    noteSecretAdd: vi.fn(() => Promise.resolve('a1')),
    noteSecretShow: vi.fn(() => Promise.resolve(VALUE)),
    noteSecretCopy: vi.fn(() => Promise.resolve(true)),
    noteSecretSettle: vi.fn(() => Promise.resolve<string | null>(null)),
    noteSecretUpdateLink: vi.fn(() => Promise.resolve()),
    noteSecretAsk: vi.fn(() => Promise.resolve(true)),
    backupsReplace: vi.fn(() => Promise.resolve()),
    onScreenAway: vi.fn((callback: () => void) => {
      away = callback;
      return Promise.resolve(() => {});
    }),
    notesList: vi.fn(() => Promise.resolve(notes)),
    notesGet: vi.fn(() => Promise.resolve(notes[0] ?? note())),
    notesUpdate: vi.fn(() => Promise.resolve(note())),
    notesPromote: vi.fn(() => new Promise(() => {})),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
  return { api: api as unknown as DataApi & typeof api, away: () => away() };
}

describe('secret text in the editor (D-200)', () => {
  async function setup(text: string, ids: string[] = []) {
    const { api, away } = makeApi();
    const saved: string[] = [];
    const keep = vi.fn(() => Promise.resolve(true));
    const failed = vi.fn<(error: UiError) => void>();
    function Harness() {
      const secrets = useNoteSecrets(api, failed);
      const [first] = useState(text);
      return (
        <>
          <NoteBodyEditor
            initialText={first}
            onChange={(next) => saved.push(next)}
            onSubmit={() => {}}
            secrets={{ noteId: 'n1', ids, secrets, keep }}
          />
          <SecretLines secrets={secrets} onPrivate={() => {}} />
          {secrets.asking && <p>held open</p>}
        </>
      );
    }
    const drawn = render(<Harness />);
    const view = EditorView.findFromDOM(await screen.findByRole('textbox', { name: 'Note' }));
    if (!view) throw new Error('no editor');
    return { api, away, view, saved, keep, failed, unmount: drawn.unmount };
  }

  it('takes the selected text out of the note and shows dots', async () => {
    const { api, view, saved, keep } = await setup(`password: ${VALUE} !`);
    view.dispatch({ selection: { anchor: 9, head: 18 } });
    await userEvent.click(screen.getByRole('button', { name: 'Make secret' }));
    await waitFor(() => expect(api.noteSecretSettle).toHaveBeenCalledWith('n1', 'a1', VALUE));
    expect(api.noteSecretAdd).toHaveBeenCalledWith('n1', VALUE);
    expect(saved.at(-1)).toBe('password: {{secret:a1}} !');
    expect(keep).toHaveBeenCalled();
    expect(view.contentDOM).toHaveTextContent('••••••');
    expect(view.contentDOM).not.toHaveTextContent(/hunter2|secret:/);
    // No step of undo has it.
    undo(view);
    expect(view.state.doc.toString()).not.toContain(VALUE);
    expect(await screen.findByText(/Backups of the last 7 days/)).toBeInTheDocument();
  });

  it('offers to delete old backups, and to update a link that still shows it', async () => {
    const { api, view } = await setup(VALUE);
    api.noteSecretSettle.mockResolvedValueOnce('link1');
    view.dispatch({ selection: { anchor: 0, head: 7 } });
    fireEvent.keyDown(view.contentDOM, { key: 'h', keyCode: 72, ctrlKey: true, shiftKey: true });
    const update = await screen.findByRole('button', { name: 'Update the link' });
    api.noteSecretUpdateLink.mockRejectedValueOnce({ code: 'offline' });
    await userEvent.click(update);
    expect(await screen.findByText(/could not be updated/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update the link' }));
    expect(api.noteSecretUpdateLink).toHaveBeenLastCalledWith('link1');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete old backups' }));
    expect(api.backupsReplace).toHaveBeenCalled();
    expect(await screen.findByText(/older ones are deleted/)).toBeInTheDocument();
  });

  it('types one in a field of its own when nothing is selected', async () => {
    const { api, view, saved } = await setup('pw ');
    view.dispatch({ selection: { anchor: 3 } });
    await userEvent.click(screen.getByRole('button', { name: 'Make secret' }));
    const field = screen.getByLabelText('Secret text', { selector: 'input' });
    expect(field).toHaveFocus();
    await userEvent.type(field, `${VALUE}{Enter}`);
    await waitFor(() => expect(saved.at(-1)).toBe('pw {{secret:a1}}'));
    expect(api.noteSecretAdd).toHaveBeenCalledWith('n1', VALUE);
    expect(saved.join()).not.toContain(VALUE);
    expect(screen.queryByLabelText('Secret text', { selector: 'input' })).toBeNull();
  });

  it('does not put a secret in a secret, and leaves a typed reference as text', async () => {
    const { api, view } = await setup('{{secret:a1}} {{secret:zz}}', ['a1']);
    expect(view.contentDOM).toHaveTextContent('{{secret:zz}}');
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    await userEvent.click(screen.getByRole('button', { name: 'Make secret' }));
    expect(await screen.findByText(/a secret in that text already/)).toBeInTheDocument();
    expect(api.noteSecretAdd).not.toHaveBeenCalled();
  });

  it('shows the value for ten seconds, and hides it at once when nobody sees the screen', async () => {
    const { view, away } = await setup('{{secret:a1}}', ['a1']);
    vi.useFakeTimers();
    try {
      const press = async (name: string) => {
        fireEvent.click(screen.getByRole('button', { name }));
        await act(() => vi.advanceTimersByTimeAsync(0));
      };
      await press('Show');
      expect(view.contentDOM).toHaveTextContent(VALUE);
      await act(() => vi.advanceTimersByTimeAsync(SHOWN_MS - 1));
      expect(view.contentDOM).toHaveTextContent(VALUE);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(view.contentDOM).not.toHaveTextContent(VALUE);
      await press('Show');
      act(away);
      expect(view.contentDOM).not.toHaveTextContent(VALUE);
      await press('Show');
      await press('Hide');
      expect(view.contentDOM).not.toHaveTextContent(VALUE);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a typed secret in its field when it could not be stored', async () => {
    const { api, saved } = await setup('pw ');
    await userEvent.click(screen.getByRole('button', { name: 'Make secret' }));
    const field = screen.getByLabelText('Secret text', { selector: 'input' });
    api.noteSecretAdd.mockRejectedValueOnce({ code: 'secret', why: 'unavailable' });
    await userEvent.type(field, `${VALUE}{Enter}`);
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue(VALUE);
    expect(saved).toEqual([]);
    await userEvent.type(field, '{Enter}');
    await waitFor(() => expect(saved.at(-1)).toContain('{{secret:a1}}'));
    expect(field).not.toBeInTheDocument();
  });

  it('says that macOS asks, stays quiet after a no, and says why it cannot open one (D-210)', async () => {
    const { api, view, failed } = await setup('{{secret:a1}}', ['a1']);
    const show = screen.getByRole('button', { name: 'Show' });
    const answers = [
      { code: 'secret', why: 'cancelled' },
      { code: 'secret', why: 'not_here' },
    ];
    for (const answer of answers) {
      let no: (reason: unknown) => void = () => {};
      api.noteSecretShow.mockReturnValueOnce(new Promise((_, reject) => (no = reject)));
      await userEvent.click(show);
      expect(screen.getByText('held open')).toBeInTheDocument();
      await act(async () => no(answer));
      expect(screen.queryByText('held open')).toBeNull();
      expect(view.contentDOM).not.toHaveTextContent(VALUE);
    }
    expect(failed.mock.calls).toEqual([[answers[1]]]);
    const said = failed.mock.calls.map(([error]) => i18n.t(errorMessageKey(error)));
    expect(said.join()).toMatch(/Cannot be opened on this/);
  });

  it('copies without the page getting the value', async () => {
    const { api } = await setup('{{secret:a1}}', ['a1']);
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(api.noteSecretCopy).toHaveBeenCalledWith('n1', 'a1');
    expect(api.noteSecretShow).not.toHaveBeenCalled();
    expect(await screen.findByText(/emptied after a minute/)).toBeInTheDocument();
  });

  it('leaves the note as dots, and comes back to the same note as itself', async () => {
    const { view } = await setup('a {{secret:a1}} b', ['a1']);
    const { state } = view;
    const out = (text: string) =>
      state.facet(EditorView.clipboardOutputFilter).reduce((all, one) => one(all, state), text);
    const back = (text: string) =>
      state.facet(EditorView.clipboardInputFilter).reduce((all, one) => one(all, state), text);
    expect(out(state.doc.toString())).toBe('a •••••• b');
    expect(leaving(state, '| {{secret:a1}} |')).toBe('| •••••• |');
    expect(back('a •••••• b')).toBe('a •••••• b');
    view.dispatch({ selection: { anchor: 0, head: state.doc.length } });
    fireEvent.copy(view.contentDOM);
    expect(back('a •••••• b')).toBe('a {{secret:a1}} b');
    expect(back('other')).toBe('other');
  });

  it('has no "Make secret" in the notes of a todo', () => {
    render(<NoteBodyEditor initialText="x" onChange={() => {}} onSubmit={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Make secret' })).toBeNull();
  });
});

describe('secret text in the list of notes (D-200)', () => {
  async function list(notes: Note[]) {
    const made = makeApi(notes);
    const onMakeTasks = vi.fn();
    function Harness() {
      const state = useNotes(made.api, 's1');
      return (
        <NotesSection
          state={state}
          reminders={fakeReminders()}
          now={{ date: '2026-12-31', time: '08:00' }}
          onMakeTasks={onMakeTasks}
        />
      );
    }
    render(<Harness />);
    await screen.findByRole('button', { name: /^Edit/ });
    return { ...made, onMakeTasks, user: userEvent.setup() };
  }

  it('shows dots in the preview and in the name of a note', async () => {
    await list([note({ title: '', body: 'pw {{secret:a1}}\nand {{secret:a1}}', secrets: ['a1'] })]);
    expect(screen.getByRole('button', { name: 'Edit pw ••••••' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('{{secret');
  });

  it('says that the secrets stay behind before it becomes a doc, and in tasks they are dots', async () => {
    const { api, user, onMakeTasks } = await list([
      note({ body: '- [ ] log in with {{secret:a1}}', secrets: ['a1'] }),
    ]);
    await user.click(screen.getByRole('button', { name: 'More for Server' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Turn into a doc' }));
    expect(api.notesPromote).not.toHaveBeenCalled();
    expect(screen.getByText(/stays behind/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Server' }));
    await user.click(await screen.findByRole('button', { name: 'Make tasks' }));
    await waitFor(() => expect(onMakeTasks).toHaveBeenCalledWith('- [ ] log in with ••••••'));

    await user.click(screen.getByRole('button', { name: 'Turn into a doc' }));
    expect(api.notesPromote).toHaveBeenCalledWith('n1');
  });

  it('offers to hide what looks like a password when the note is closed', async () => {
    const { api, user } = await list([note()]);
    await user.click(screen.getByRole('button', { name: 'Edit Server' }));
    await user.click(await screen.findByRole('button', { name: 'Done' }));
    expect(await screen.findByText(/looks like it holds a password/)).toBeInTheDocument();
    expect(api.noteSecretAdd).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Make it secret' }));
    await waitFor(() =>
      expect(api.notesUpdate).toHaveBeenCalledWith('n1', { body: 'password: {{secret:a1}}' }),
    );
    expect(api.noteSecretSettle).toHaveBeenCalledWith('n1', 'a1', VALUE);
  });

  it('asks nothing about a private note, or one without a password', async () => {
    for (const one of [note({ private: true }), note({ body: 'milk' })]) {
      const { api, user } = await list([one]);
      await user.click(screen.getByRole('button', { name: /^Edit Server/ }));
      await user.click(await screen.findByRole('button', { name: 'Done' }));
      await screen.findByRole('button', { name: /^Edit Server/ });
      expect(api.noteSecretAsk).not.toHaveBeenCalled();
      document.body.replaceChildren();
    }
  });

  it('offers no undo that would bring the text back', async () => {
    const { user, api } = await list([note()]);
    await user.click(screen.getByRole('button', { name: 'Edit Server' }));
    const view = EditorView.findFromDOM(await screen.findByRole('textbox', { name: 'Note' }));
    act(() => view?.dispatch({ selection: { anchor: 10, head: 17 } }));
    await user.click(screen.getByRole('button', { name: 'Make secret' }));
    await waitFor(() => expect(api.noteSecretSettle).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('button', { name: 'Edit Server' });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});
