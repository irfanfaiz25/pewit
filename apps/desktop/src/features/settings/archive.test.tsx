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
      await result.current.exportAll(false);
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
      await result.current.exportAll(false);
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
      await result.current.confirmImport();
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

  it('has the values of secrets only when asked, and says so (D-200)', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export everything…' }));
    expect(api.exportAll).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/as plain text. Keep/)).toBeNull();
    vi.mocked(api.exportAll).mockResolvedValueOnce({ ...exportResult, secrets: 2 });
    await userEvent.click(screen.getByRole('checkbox', { name: /Include secret text/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Export everything…' }));
    expect(api.exportAll).toHaveBeenLastCalledWith(true);
    expect(await screen.findByText(/2 secrets are in it as plain text/)).toBeInTheDocument();
  });
});
