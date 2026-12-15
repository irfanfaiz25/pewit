import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { TodoRow } from './TodoRow';

const todo: Todo = {
  id: 't1',
  spaceId: 's1',
  title: 'Call vendor',
  notes: '',
  doneAt: null,
  dueDate: '2026-12-20',
  dueTime: '09:00',
  position: 1,
  createdAt: 0,
  updatedAt: 0,
};
const now = { date: '2026-12-16', time: '08:00' };

function setup(onSave = vi.fn(() => Promise.resolve(true))) {
  void i18n.changeLanguage('en');
  render(
    <ul>
      <TodoRow todo={todo} now={now} onToggle={() => {}} onDelete={() => {}} onSave={onSave} />
    </ul>,
  );
  return onSave;
}

describe('TodoRow editing', () => {
  it('opens the form with the current values and saves the changes with Enter', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    const title = screen.getByRole('textbox', { name: 'Title' });
    expect(title).toHaveValue('Call vendor');
    expect(screen.getByLabelText('Due date')).toHaveValue('2026-12-20');

    await userEvent.clear(title);
    await userEvent.type(title, 'Call the vendor{Enter}');
    expect(onSave).toHaveBeenCalledWith({
      title: 'Call the vendor',
      notes: '',
      dueDate: '2026-12-20',
      dueTime: '09:00',
    });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull());
  });

  it('clears the due date and its time together', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear due date' }));
    expect(screen.getByLabelText('Due time')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ dueDate: '', dueTime: '' }));
  });

  it('Escape cancels without saving, and an empty title cannot be saved', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Title' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Edit Call vendor' })).toBeInTheDocument();
  });

  it('stays open when saving fails', async () => {
    setup(vi.fn(() => Promise.resolve(false)));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  });
});
