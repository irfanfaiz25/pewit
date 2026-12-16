import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { PanelSizeContext, type PanelSize } from '@/features/panel/panelSize';
import type { DataApi, ReminderLine } from '@/lib/ipc/data';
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
