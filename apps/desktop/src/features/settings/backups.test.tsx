import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { BackupInfo, BackupsApi } from '@/lib/ipc/backups';
import { BackupsSection } from './BackupsSection';
import { useBackups } from './useBackups';

const backup = (patch: Partial<BackupInfo> = {}): BackupInfo => ({
  id: 'daily/pewit-daily-2026-12-16.sqlite3',
  kind: 'daily',
  createdAt: Date.UTC(2026, 11, 16, 9, 30),
  sizeBytes: 150_000,
  ...patch,
});

function makeApi(initial: BackupInfo[] = [backup()], overrides: Partial<BackupsApi> = {}) {
  return {
    list: vi.fn(() => Promise.resolve(initial)),
    create: vi.fn(() => Promise.resolve()),
    restore: vi.fn(() => Promise.resolve()),
    ...overrides,
  } satisfies BackupsApi;
}

function Harness({ api }: { api: BackupsApi }) {
  return <BackupsSection backups={useBackups(api)} />;
}

describe('useBackups', () => {
  it('loads the list, backs up now and reloads', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useBackups(api));
    await waitFor(() => expect(result.current.backups).toHaveLength(1));
    await act(async () => {
      await result.current.backUpNow();
    });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('reports a restore that was refused, and does not say it is restarting', async () => {
    const api = makeApi([backup()], { restore: vi.fn(() => Promise.reject('unusable')) });
    const { result } = renderHook(() => useBackups(api));
    await waitFor(() => expect(result.current.backups).toHaveLength(1));
    await act(async () => {
      await result.current.restore(backup());
    });
    expect(result.current.error).toBe('unusable');
    expect(result.current.restarting).toBe(false);
  });

  it('treats an unexpected failure as unknown', async () => {
    const api = makeApi([], { create: vi.fn(() => Promise.reject(new Error('x'))) });
    const { result } = renderHook(() => useBackups(api));
    await act(async () => {
      await result.current.backUpNow();
    });
    expect(result.current.error).toBe('unknown');
  });
});

describe('BackupsSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('lists the backups with their kind and size', async () => {
    render(
      <Harness
        api={makeApi([
          backup(),
          backup({ id: 'pewit-before-v4-1.sqlite3', kind: 'before_update', sizeBytes: 12 }),
        ])}
      />,
    );
    expect(await screen.findByText(/Daily backup · 146 KB/)).toBeInTheDocument();
    expect(screen.getByText(/Before an update · 12 B/)).toBeInTheDocument();
  });

  it('says when there is none yet', async () => {
    render(<Harness api={makeApi([])} />);
    expect(await screen.findByText(/No backups yet/)).toBeInTheDocument();
  });

  it('backs up on request', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Back up now' }));
    await waitFor(() => expect(api.create).toHaveBeenCalled());
  });

  it('asks before restoring, and restores only after the confirmation', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: /^Restore the backup of/ }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Pewit restarts');
    expect(api.restore).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /^Restore the backup of/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Restore and restart' }));
    await waitFor(() =>
      expect(api.restore).toHaveBeenCalledWith('daily/pewit-daily-2026-12-16.sqlite3'),
    );
    expect(await screen.findByText('Restoring… Pewit is restarting.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled();
  });

  it('explains a backup that could not be used', async () => {
    const api = makeApi([backup()], { restore: vi.fn(() => Promise.reject('unusable')) });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: /^Restore the backup of/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Restore and restart' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('damaged or from a newer Pewit');
  });

  it('speaks Indonesian', async () => {
    await i18n.changeLanguage('id');
    render(<Harness api={makeApi()} />);
    expect(await screen.findByRole('button', { name: 'Cadangkan sekarang' })).toBeInTheDocument();
    expect(await screen.findByText(/Cadangan harian/)).toBeInTheDocument();
  });
});
