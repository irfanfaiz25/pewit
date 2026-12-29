import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { DocsFolderApi, DocsFolderState, MovePlan } from '@/lib/ipc/docsFolder';
import { AboutSection } from './AboutSection';
import { DocsFolderSection } from './DocsFolderSection';
import { useDocsFolder } from './useDocsFolder';

const home: DocsFolderState = {
  path: '/Users/me/Documents/Pewit',
  isDefault: true,
  available: true,
  restartNeeded: false,
  nextPath: null,
};

const plan = (patch: Partial<MovePlan> = {}): MovePlan => ({
  target: '/Volumes/Cloud/Notes',
  folders: 3,
  files: 12,
  bytes: 150_000,
  conflicts: [],
  conflictCount: 0,
  problem: null,
  ...patch,
});

function makeApi(overrides: Partial<DocsFolderApi> = {}) {
  return {
    state: vi.fn(() => Promise.resolve(home)),
    preview: vi.fn(() => Promise.resolve<MovePlan | null>(plan())),
    apply: vi.fn(() =>
      Promise.resolve({
        ...home,
        restartNeeded: true,
        nextPath: '/Volumes/Cloud/Notes',
      }),
    ),
    reset: vi.fn(() => Promise.resolve(home)),
    cancel: vi.fn(() => Promise.resolve()),
    restart: vi.fn(() => Promise.resolve()),
    ...overrides,
  } satisfies DocsFolderApi;
}

function Harness({ api }: { api: DocsFolderApi }) {
  return <DocsFolderSection folder={useDocsFolder(api)} />;
}

describe('DocsFolderSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows where the docs are and that it is the default', async () => {
    render(<Harness api={makeApi()} />);
    expect(await screen.findByText('/Users/me/Documents/Pewit')).toBeInTheDocument();
    expect(screen.getByText('This is the default folder.')).toBeInTheDocument();
  });

  it('warns when the folder cannot be found', async () => {
    const api = makeApi({ state: vi.fn(() => Promise.resolve({ ...home, available: false })) });
    render(<Harness api={api} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be found');
  });

  it('previews, then copies only after the yes, then offers a restart', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move…' }));
    expect(await screen.findByText('/Volumes/Cloud/Notes')).toBeInTheDocument();
    expect(screen.getByText('12 files in 3 folders (146 KB) would be copied.')).toBeInTheDocument();
    expect(api.apply).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Move…' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Copy and use this folder' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('The docs folder will change')).toBeInTheDocument();
    expect(screen.queryByText(/would be copied/)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(api.restart).toHaveBeenCalled();
  });

  it('cannot copy when files would be overwritten, and names some of them', async () => {
    const api = makeApi({
      preview: vi.fn(() =>
        Promise.resolve(plan({ conflictCount: 7, conflicts: ['Work/plan.md', 'Home/list.md'] })),
      ),
    });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move…' }));
    expect(await screen.findByText(/7 files already exist there/)).toBeInTheDocument();
    expect(screen.getByText('Work/plan.md')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy and use this folder' })).toBeDisabled();
  });

  it('explains a folder that cannot be used', async () => {
    const api = makeApi({
      preview: vi.fn(() => Promise.resolve(plan({ problem: 'inside_current' }))),
    });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move…' }));
    expect(await screen.findByText(/inside the current docs folder/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy and use this folder' })).toBeDisabled();
  });

  it('cancels a preview and tells the native side', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('This is what moving would do')).toBeNull();
    expect(api.cancel).toHaveBeenCalled();
  });

  it('offers the default folder again when another one is in use', async () => {
    const api = makeApi({
      state: vi.fn(() =>
        Promise.resolve({ ...home, path: '/Volumes/Cloud/Notes', isDefault: false }),
      ),
    });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Use the default folder' }));
    expect(api.reset).toHaveBeenCalled();
  });

  it('shows why the copy failed', async () => {
    const api = makeApi({ apply: vi.fn(() => Promise.reject('copy_failed')) });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Copy and use this folder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('nothing was changed');
  });
});

describe('useDocsFolder', () => {
  it('keeps the preview when a dialog is cancelled', async () => {
    const api = makeApi({ preview: vi.fn(() => Promise.resolve(null)) });
    const { result } = renderHook(() => useDocsFolder(api));
    await act(async () => {
      await result.current.choose();
    });
    expect(result.current.plan).toBeNull();
    expect(result.current.busy).toBe(false);
  });
});

describe('AboutSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the version, the folders and the privacy line', async () => {
    const api = {
      lastStop: () => Promise.resolve(null),
      copy: () => Promise.resolve(true),
      about: vi.fn(() =>
        Promise.resolve({
          name: 'Pewit',
          version: '0.1.0',
          development: true,
          dataDir: '/data',
          docsDir: '/docs',
          logsDir: '/data/logs',
          crashReports: 2,
        }),
      ),
    };
    render(<AboutSection api={api} />);
    expect(await screen.findByText(/Pewit 0\.1\.0/)).toHaveTextContent('development build');
    expect(screen.getByText('/data')).toBeInTheDocument();
    expect(screen.getByText('/docs')).toBeInTheDocument();
    expect(screen.getByText('/data/logs')).toBeInTheDocument();
    expect(screen.getByText(/2 reports\./)).toBeInTheDocument();
    expect(
      screen.getByText(
        /network for three things only: the update check.*shared links.*and prayer times/,
      ),
    ).toBeInTheDocument();
  });

  it('says there are no crash reports, in the singular and in Indonesian', async () => {
    const about = (crashReports: number) => ({
      lastStop: () => Promise.resolve(null),
      copy: () => Promise.resolve(true),
      about: () =>
        Promise.resolve({
          name: 'Pewit',
          version: '0.1.0',
          development: false,
          dataDir: '/data',
          docsDir: '/docs',
          logsDir: '/data/logs',
          crashReports,
        }),
    });
    const { unmount } = render(<AboutSection api={about(0)} />);
    expect(await screen.findByText(/^None\./)).toBeInTheDocument();
    unmount();
    const one = render(<AboutSection api={about(1)} />);
    expect(await screen.findByText(/^1 report\./)).toBeInTheDocument();
    one.unmount();
    await i18n.changeLanguage('id');
    render(<AboutSection api={about(0)} />);
    expect(await screen.findByText(/^Tidak ada\./)).toBeInTheDocument();
  });

  it('says when the details cannot be read', async () => {
    render(
      <AboutSection
        api={{
          lastStop: () => Promise.reject(new Error('x')),
          copy: () => Promise.resolve(true),
          about: () => Promise.reject(new Error('x')),
        }}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('could not read its details');
  });
});
