import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { PanelSizeContext, type PanelSize } from '@/features/panel/panelSize';
import type { DataApi, NewTaskLine, PastedLine, ReminderLine } from '@/lib/ipc/data';
import { QuickAdd } from './QuickAdd';

function setup(size: PanelSize) {
  const api = {
    todosParse: vi.fn(() =>
      Promise.resolve({ title: '', dueDate: null, dueTime: null, remind: true }),
    ),
    remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
  } as unknown as DataApi;
  render(
    <PanelSizeContext.Provider value={size}>
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={() => Promise.resolve(true)}
        onReminder={() => Promise.resolve(true)}
      />
    </PanelSizeContext.Provider>,
  );
}

describe('QuickAdd by panel size', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('has the full hint and the Enter key when there is room', () => {
    for (const size of ['wide', 'medium'] as const) {
      document.body.innerHTML = '';
      setup(size);
      expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveAttribute(
        'placeholder',
        'Add a todo. Try: call vendor tomorrow 9am',
      );
      expect(document.querySelector('kbd')).not.toBeNull();
    }
  });

  it('has a short hint that is not cut off, and no key chip, when narrow', () => {
    setup('narrow');
    expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveAttribute(
      'placeholder',
      'Add a todo',
    );
    expect(document.querySelector('kbd')).toBeNull();
  });
});

describe('QuickAdd reminders', () => {
  function setupLine(line: ReminderLine) {
    void i18n.changeLanguage('en');
    const api = {
      todosParse: vi.fn(() =>
        Promise.resolve({ title: '', dueDate: null, dueTime: null, remind: true }),
      ),
      remindersParse: vi.fn(() => Promise.resolve(line)),
    } as unknown as DataApi;
    const onSubmit = vi.fn(() => Promise.resolve(true));
    const onReminder = vi.fn(() => Promise.resolve(true));
    render(
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={onSubmit}
        onReminder={onReminder}
      />,
    );
    return { onSubmit, onReminder };
  }

  const input = () => screen.getByRole('textbox', { name: 'Add a todo' });

  it('previews a repeat in words', async () => {
    void i18n.changeLanguage('en');
    const api = {
      todosParse: vi.fn(() =>
        Promise.resolve({
          title: 'standup',
          dueDate: '2026-12-21',
          dueTime: null,
          remind: true,
          repeatDays: 1 | 8,
        }),
      ),
      remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
    } as unknown as DataApi;
    render(
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={vi.fn(() => Promise.resolve(true))}
        onReminder={vi.fn(() => Promise.resolve(true))}
      />,
    );
    await userEvent.type(input(), 'standup every monday and thursday');
    expect(await screen.findByText(/repeats every Monday and Thursday/)).toBeInTheDocument();
  });

  it('previews a reminder line and saves it as a reminder, not a todo', async () => {
    const { onSubmit, onReminder } = setupLine({
      kind: 'reminder',
      title: 'call vendor',
      date: '2026-12-17',
      time: '09:00',
    });
    await userEvent.type(input(), 'remind me to call vendor tomorrow 9am');
    expect(await screen.findByText('Reminder Tomorrow 9:00 AM: call vendor')).toBeInTheDocument();
    await userEvent.type(input(), '{Enter}');
    await waitFor(() =>
      expect(onReminder).toHaveBeenCalledWith('remind me to call vendor tomorrow 9am'),
    );
    expect(onSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(input()).toHaveValue(''));
  });

  it('does not save a reminder line that says no time, and says what is missing', async () => {
    const { onSubmit, onReminder } = setupLine({ kind: 'needs_time' });
    await userEvent.type(input(), 'remind me to call vendor{Enter}');
    expect(
      await screen.findByText('Say when, for example: remind me tomorrow 9am'),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onReminder).not.toHaveBeenCalled();
    expect(input()).toHaveValue('remind me to call vendor');
  });

  it('saves an ordinary line as a todo', async () => {
    const { onSubmit, onReminder } = setupLine({ kind: 'not_a_reminder' });
    await userEvent.type(input(), 'call vendor{Enter}');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('call vendor', undefined));
    expect(onReminder).not.toHaveBeenCalled();
  });
});

describe('QuickAdd bell', () => {
  function setupTimed(remind: boolean) {
    void i18n.changeLanguage('en');
    const api = {
      todosParse: vi.fn(() =>
        Promise.resolve({ title: 'call', dueDate: '2026-12-17', dueTime: '09:00', remind }),
      ),
      remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
    } as unknown as DataApi;
    const onSubmit = vi.fn(() => Promise.resolve(true));
    render(
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={onSubmit}
        onReminder={() => Promise.resolve(true)}
      />,
    );
    return onSubmit;
  }

  it('shows the bell for a todo with a time and lets it be turned off for this todo', async () => {
    const onSubmit = setupTimed(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a todo' }), 'call tomorrow 9am');
    const bell = await screen.findByRole('button', { name: /Reminder on/ });
    await userEvent.click(bell);
    expect(screen.getByRole('button', { name: /Reminder off/ })).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('call tomorrow 9am', false));
  });

  it('can turn the bell on when the setting is off', async () => {
    const onSubmit = setupTimed(false);
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a todo' }), 'call tomorrow 9am');
    await userEvent.click(await screen.findByRole('button', { name: /Reminder off/ }));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('call tomorrow 9am', true));
  });

  it('has no bell for a todo without a time', async () => {
    setup('wide');
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a todo' }), 'buy milk');
    expect(screen.queryByRole('button', { name: /Reminder/ })).toBeNull();
  });
});

describe('QuickAdd smart paste', () => {
  const line = (text: string, patch: Partial<PastedLine> = {}): PastedLine => ({
    text,
    title: text,
    dueDate: null,
    dueTime: null,
    step: false,
    done: false,
    ...patch,
  });

  function setupPaste(lines: PastedLine[], { incoming }: { incoming?: string } = {}) {
    void i18n.changeLanguage('en');
    const api = {
      todosParse: vi.fn(() =>
        Promise.resolve({ title: '', dueDate: '2026-12-18', dueTime: null, remind: true }),
      ),
      remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
      todosParsePaste: vi.fn(() => Promise.resolve({ lines, truncated: false, remind: true })),
    } as unknown as DataApi;
    const onAddMany = vi.fn<(tasks: NewTaskLine[]) => Promise<boolean>>(() =>
      Promise.resolve(true),
    );
    const onIncomingTaken = vi.fn();
    render(
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={() => Promise.resolve(true)}
        onReminder={() => Promise.resolve(true)}
        onAddMany={onAddMany}
        incoming={incoming}
        onIncomingTaken={onIncomingTaken}
      />,
    );
    return { api, onAddMany, onIncomingTaken };
  }

  const paste = async (text: string) => {
    const field = screen.getByRole('textbox', { name: 'Add a todo' });
    await userEvent.click(field);
    await userEvent.paste(text);
  };

  it('previews a pasted list and adds the tasks in one step with Enter', async () => {
    const { onAddMany } = setupPaste([
      line('call vendor tomorrow 9am', { dueDate: '2026-12-17', dueTime: '09:00' }),
      line('send invoice'),
      line('book room'),
    ]);
    await paste('1. call vendor tomorrow 9am\n2. send invoice\n3. book room');
    expect(await screen.findByRole('region', { name: 'Tasks from the paste' })).toBeInTheDocument();
    expect(screen.getByText('3 lines pasted')).toBeInTheDocument();
    expect(screen.getByText(/Tomorrow/)).toBeInTheDocument();

    // The add button has the focus, so Enter adds.
    await userEvent.keyboard('{Enter}');
    expect(onAddMany).toHaveBeenCalledWith([
      { text: 'call vendor tomorrow 9am', steps: [] },
      { text: 'send invoice', steps: [] },
      { text: 'book room', steps: [] },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Tasks from the paste' })).toBeNull(),
    );
  });

  it('switches to one task with steps, leaves ticked lines out, and re-reads an edit', async () => {
    const { api, onAddMany } = setupPaste([
      line('Trip'),
      line('passport'),
      line('visa', { done: true }),
    ]);
    await paste('Trip\npassport\n[x] visa');
    await screen.findByRole('region', { name: 'Tasks from the paste' });
    expect(screen.getByRole('checkbox', { name: 'Add “visa”' })).toHaveAttribute(
      'aria-checked',
      'false',
    );

    await userEvent.click(screen.getByRole('button', { name: '1 task with 1 step' }));
    const first = screen.getByRole('textbox', { name: 'Line 1' });
    await userEvent.type(first, ' friday');
    await waitFor(() => expect(api.todosParse).toHaveBeenCalledWith('Trip friday'));
    await userEvent.click(screen.getByRole('button', { name: /Add with 1 step/ }));
    expect(onAddMany).toHaveBeenCalledWith([{ text: 'Trip friday', steps: ['passport'] }]);
  });

  it('Esc pastes the text as one line instead, as before', async () => {
    const { onAddMany } = setupPaste([line('a'), line('b')]);
    await paste('a\nb');
    await screen.findByRole('region', { name: 'Tasks from the paste' });
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('textbox', { name: 'Add a todo' })).toHaveValue('a b');
    expect(onAddMany).not.toHaveBeenCalled();
  });

  it('pastes one line, or text that is not a list, as usual', async () => {
    const { api } = setupPaste([]);
    await paste('just one line');
    expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveValue('just one line');
    expect(api.todosParsePaste).not.toHaveBeenCalled();

    // Two lines the backend does not take for a list (no lines back) go in joined.
    await paste(' and\nmore');
    expect(api.todosParsePaste).toHaveBeenCalledWith(' and\nmore');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveValue(
        'just one line and more',
      ),
    );
  });

  it('previews text sent from a note or a scan', async () => {
    const { api, onIncomingTaken } = setupPaste([line('a'), line('b')], { incoming: 'a\nb' });
    expect(await screen.findByRole('region', { name: 'Tasks from the paste' })).toBeInTheDocument();
    expect(api.todosParsePaste).toHaveBeenCalledWith('a\nb');
    expect(onIncomingTaken).toHaveBeenCalledTimes(1);
  });
});
