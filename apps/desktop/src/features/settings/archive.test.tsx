import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { ArchiveApi, ExportResult, ImportSummary } from '@/lib/ipc/archive';
import { ArchiveSection } from './ArchiveSection';
import { useArchive } from './useArchive';

const kind = (added = 0, existing = 0, skipped = 0) => ({ added, existing, skipped });

const summary = (patch: Partial<ImportSummary> = {}): ImportSummary => ({
  spaces: kind(1),
  todos: kind(3, 1, 2),
  notes: kind(2),
  docs: kind(1, 0, 1),
  reminders: kind(),
  steps: kind(4),
  series: kind(1),
  projects: kind(1),
  findings: kind(2),
  secrets: 0,
  secretsClosed: 0,
  secretsFailed: 0,
  exportedAt: 0,
  ...patch,
});

const exportResult: ExportResult = {
  path: '/Users/me/Documents/Pewit export 2026-12-16',
  spaces: 2,
  todos: 5,
  notes: 3,
  reminders: 1,
  docs: 4,
  steps: 6,
  series: 1,
  findings: 2,
  docsFailed: 0,
  secrets: 0,
  secretsFailed: 0,
  picturesFailed: 0,
};

function makeApi(overrides: Partial<ArchiveApi> = {}) {
  return {
    exportAll: vi.fn(() => Promise.resolve<ExportResult | null>(exportResult)),
    importPreview: vi.fn(() => Promise.resolve<ImportSummary | null>(summary())),
    importApply: vi.fn(() => Promise.resolve(summary())),
    importCancel: vi.fn(() => Promise.resolve()),
    ...overrides,
  } satisfies ArchiveApi;
}

function Harness({ api }: { api: ArchiveApi }) {
  return <ArchiveSection archive={useArchive(api)} />;
}

describe('useArchive', () => {
  it('keeps what was shown when a dialog is cancelled', async () => {
    const api = makeApi({ importPreview: vi.fn(() => Promise.resolve(null)) });
    const { result } = renderHook(() => useArchive(api));
    await act(async () => {
      await result.current.exportAll(null);
    });
    expect(result.current.exported).toEqual(exportResult);
    await act(async () => {
      await result.current.chooseImport();
    });
    expect(result.current.preview).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('shows a failure and turns busy off again', async () => {
    const api = makeApi({ exportAll: vi.fn(() => Promise.reject('io')) });
    const { result } = renderHook(() => useArchive(api));
    await act(async () => {
      await result.current.exportAll(null);
    });
    expect(result.current.error).toBe('io');
    expect(result.current.busy).toBe(false);
  });

  it('previews, then imports, then forgets the preview', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useArchive(api));
    await act(async () => {
      await result.current.chooseImport();
    });
    expect(result.current.preview).not.toBeNull();
    expect(api.importApply).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.confirmImport(null);
    });
    expect(result.current.preview).toBeNull();
    expect(result.current.imported).not.toBeNull();
  });

  it('tells the native side when a preview is cancelled', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useArchive(api));
    await act(async () => {
      await result.current.chooseImport();
    });
    act(() => result.current.cancelImport());
    expect(result.current.preview).toBeNull();
    expect(api.importCancel).toHaveBeenCalled();
  });
});

describe('ArchiveSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('exports and says where and what', async () => {
    render(<Harness api={makeApi()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export everything…' }));
    expect(
      await screen.findByText('/Users/me/Documents/Pewit export 2026-12-16'),
    ).toBeInTheDocument();
    expect(screen.getByText('5 todos, 3 notes, 4 docs and 1 reminders.')).toBeInTheDocument();
  });

  it('warns about docs that could not be copied', async () => {
    const api = makeApi({
      exportAll: vi.fn(() => Promise.resolve({ ...exportResult, docsFailed: 2 })),
    });
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export everything…' }));
    expect(
      await screen.findByText('2 docs could not be read and were left out.'),
    ).toBeInTheDocument();
  });

  it('shows a preview as a table and imports only after the yes', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    expect(await screen.findByText('This is what importing would do')).toBeInTheDocument();
    const todos = screen.getByRole('row', { name: /Todos/ });
    expect(todos).toHaveTextContent('3');
    expect(api.importApply).not.toHaveBeenCalled();
    // The first button is disabled while a preview waits, so it cannot be started twice.
    expect(screen.getByRole('button', { name: 'Import…' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(api.importApply).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Imported.')).toBeInTheDocument();
    expect(screen.queryByText('This is what importing would do')).toBeNull();
  });

  it('cannot import a folder with nothing new', async () => {
    const api = makeApi({
      importPreview: vi.fn(() =>
        Promise.resolve(
          summary({
            spaces: kind(0, 2),
            todos: kind(0, 5),
            steps: kind(0, 3),
            series: kind(),
            notes: kind(),
            docs: kind(),
            reminders: kind(),
            projects: kind(0, 1),
            findings: kind(0, 2),
          }),
        ),
      ),
    });
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    expect(await screen.findByText('There is nothing new in that folder.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('cancels a preview', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('This is what importing would do')).toBeNull();
    expect(api.importCancel).toHaveBeenCalled();
  });

  it('explains a folder that is not an export', async () => {
    const api = makeApi({ importPreview: vi.fn(() => Promise.reject('not_an_export')) });
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not a Pewit export');
  });

  it('speaks Indonesian', async () => {
    await i18n.changeLanguage('id');
    render(<Harness api={makeApi()} />);
    expect(screen.getByRole('button', { name: 'Ekspor semuanya…' })).toBeInTheDocument();
  });

  it('has secrets only with a password typed twice, and says which could not come (D-210)', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    const go = screen.getByRole('button', { name: 'Export everything…' });
    await userEvent.click(go);
    expect(api.exportAll).toHaveBeenLastCalledWith(null);

    await userEvent.click(screen.getByRole('checkbox', { name: /Include secret text/ }));
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Password for this export'), 'long enough');
    expect(screen.getByText('The two are not the same yet.')).toBeInTheDocument();
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText('The same again'), 'long enough');
    expect(screen.getByText(/Nobody can open the secrets without it/)).toBeInTheDocument();
    vi.mocked(api.exportAll).mockResolvedValueOnce({
      ...exportResult,
      secrets: 2,
      secretsFailed: 1,
    });
    await userEvent.click(go);
    expect(api.exportAll).toHaveBeenLastCalledWith('long enough');
    expect(await screen.findByText(/2 secrets are in it, protected/)).toBeInTheDocument();
    expect(screen.getByText(/1 secret cannot be opened on this Mac/)).toBeInTheDocument();
  });

  it('imports secrets with the password of the export, or without them', async () => {
    const api = makeApi({
      importPreview: vi.fn(() => Promise.resolve(summary({ secrets: 2 }))),
      importApply: vi.fn(() => Promise.resolve(summary())),
    });
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    await userEvent.type(await screen.findByLabelText('Password of the export'), 'wrong');
    vi.mocked(api.importApply).mockRejectedValueOnce('wrong_password');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not the password/);
    // It can be tried again, or left out.
    await userEvent.clear(screen.getByLabelText('Password of the export'));
    await userEvent.click(screen.getByRole('button', { name: 'Import without secrets' }));
    expect(api.importApply).toHaveBeenLastCalledWith(null);
    expect(await screen.findByText('Imported.')).toBeInTheDocument();
  });

  it('can import only to open secrets that came to this Mac closed', async () => {
    const none = Object.fromEntries(
      [
        'spaces',
        'todos',
        'steps',
        'series',
        'notes',
        'docs',
        'reminders',
        'projects',
        'findings',
      ].map((name) => [name, kind(0, 1)]),
    );
    const api = makeApi({
      importPreview: vi.fn(() =>
        Promise.resolve(summary({ ...none, secrets: 2, secretsClosed: 1 })),
      ),
      importApply: vi.fn(() => Promise.resolve(summary({ secretsFailed: 1 }))),
    });
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import…' }));
    expect(
      await screen.findByText(/opens 1 secret that is closed on this Mac/),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Password of the export'), 'long enough');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(api.importApply).toHaveBeenLastCalledWith('long enough');
    expect(await screen.findByText(/1 secret in the export is damaged/)).toBeInTheDocument();
  });
});
