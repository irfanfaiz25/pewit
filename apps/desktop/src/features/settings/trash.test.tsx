import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { TrashApi, TrashItem } from '@/lib/ipc/trash';
import { RecentlyDeletedSection } from './RecentlyDeletedSection';
import { useTrash } from './useTrash';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;

const item = (kind: TrashItem['kind'], id: string, title: string, daysAgo: number): TrashItem => ({
  kind,
  id,
  spaceId: 'work',
  title,
  deletedAt: NOW - daysAgo * DAY,
  purgeAt: NOW - daysAgo * DAY + 30 * DAY,
});

function fakeApi(items: TrashItem[]) {
  const api: TrashApi = {
    list: vi.fn(() => Promise.resolve(items)),
    restore: vi.fn(() => Promise.resolve()),
    deleteNow: vi.fn(() => Promise.resolve()),
    spaceNames: vi.fn(() => Promise.resolve({ work: 'Work' })),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
  return api;
}

function Harness({ api }: { api: TrashApi }) {
  return <RecentlyDeletedSection trash={useTrash(api)} nowMs={NOW} />;
}

describe('Recently deleted', () => {
  it('lists what was deleted with its kind, Space and the days it has left', async () => {
    void i18n.changeLanguage('en');
    render(
      <Harness api={fakeApi([item('todo', 't', 'Call vendor', 1), item('note', 'n', '', 29)])} />,
    );
    expect(await screen.findByText('Call vendor')).toBeInTheDocument();
    expect(screen.getByText('Todo · Work · gone in 29 days')).toBeInTheDocument();
    expect(screen.getByText('Note · Work · gone in 1 day')).toBeInTheDocument();
  });

  it('says so when nothing was deleted', async () => {
    void i18n.changeLanguage('en');
    render(<Harness api={fakeApi([])} />);
    expect(await screen.findByText('Nothing deleted in the last 30 days.')).toBeInTheDocument();
  });

  it('restores an item and takes it off the list', async () => {
    void i18n.changeLanguage('en');
    const api = fakeApi([item('doc', 'd', 'Plan', 2)]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Restore “Plan”' }));
    expect(api.restore).toHaveBeenCalledWith('doc', 'd');
    await waitFor(() => expect(screen.queryByText('Plan')).toBeNull());
  });

  it('asks before deleting for good, and can be talked out of it', async () => {
    void i18n.changeLanguage('en');
    const api = fakeApi([item('todo', 't', 'Old', 3)]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete “Old” now' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(api.deleteNow).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Delete “Old” now' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(api.deleteNow).toHaveBeenCalledWith('todo', 't');
  });
});
