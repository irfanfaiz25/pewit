import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { StickyPanel } from './StickyPanel';

const SPACE = {
  id: 's1',
  name: 'Work',
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
};
const todos = [
  {
    id: 't1',
    spaceId: 's1',
    title: 'Review intern PR: checkout form',
    notes: '',
    doneAt: null,
    dueDate: null,
    dueTime: null,
    position: 1,
    createdAt: 0,
    updatedAt: 0,
  },
];

/** The size the native side has applied (`sticky_set_size` changes it). */
let stickySize = 'normal';
/** What the scan reads; a test sets it. */
let captureOutcome: unknown = null;
/** The listeners the page asks for, so a test can send the scan shortcut. */
const listeners = vi.hoisted(() => new Map<string, (event: unknown) => void>());

const invoke = vi.fn((command: string, ...rest: unknown[]): Promise<unknown> => {
  void rest;
  if (command === 'capture_text') return Promise.resolve(captureOutcome);
  if (command === 'sticky_set_size') {
    stickySize = (rest[0] as { size: string }).size;
    return Promise.resolve(stickySize);
  }
  if (command === 'sticky_state') {
    return Promise.resolve({
      pinned: true,
      size: stickySize,
      width: 360,
      height: 480,
      minWidth: 300,
      minHeight: 320,
      maxWidth: 720,
      maxHeight: 900,
    });
  }
  switch (command) {
    case 'spaces_list':
      return Promise.resolve([SPACE]);
    case 'todos_list':
      return Promise.resolve(todos);
    case 'reminders_list':
    case 'notes_list':
    case 'docs_list':
    case 'shares_list':
      return Promise.resolve([]);
    case 'shares_enabled':
      return Promise.resolve(true);
    case 'todos_counts':
      return Promise.resolve({ today: 0, upcoming: 0, open: todos.length, done: 0 });
    case 'todos_set_done':
      return Promise.resolve(todos[0]);
    default:
      return Promise.resolve(null);
  }
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: unknown) =>
    args === undefined ? invoke(command) : invoke(command, args),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, callback: (event: unknown) => void) => {
    listeners.set(name, callback);
    return Promise.resolve(() => {});
  },
}));

async function renderPanel() {
  render(<StickyPanel />);
  await act(async () => {});
}

describe('StickyPanel', () => {
  beforeEach(async () => {
    invoke.mockClear();
    stickySize = 'normal';
    await i18n.changeLanguage('en');
  });

  it('shows the todos with the pin on, and can be hidden', async () => {
    const user = userEvent.setup();
    await renderPanel();

    expect(screen.getByRole('heading', { name: 'Todos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Let other windows cover it' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Hide (Esc)' }));
    expect(invoke).toHaveBeenCalledWith('sticky_hide');
  });

  it('folds to its title row with the Space and the count, and unfolds again', async () => {
    const user = userEvent.setup();
    await renderPanel();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await user.click(screen.getByRole('button', { name: 'Collapse to the title row (⌘⇧M)' }));
    expect(invoke).toHaveBeenCalledWith('sticky_set_size', { size: 'collapsed' });
    expect(screen.getByRole('heading', { name: 'Todos' })).toBeInTheDocument();
    expect(screen.getByText('Work')).toBeInTheDocument();
    expect(screen.getByText('1 open')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resize/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Unfold (⌘⇧M)' }));
    expect(invoke).toHaveBeenCalledWith('sticky_set_size', { size: 'normal' });
    expect(screen.getByRole('button', { name: /Resize/ })).toBeInTheDocument();
  });

  it('opens Settings from its header', async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.click(screen.getByRole('button', { name: 'Open Settings' }));
    expect(invoke).toHaveBeenCalledWith('settings_open');
  });

  it('shows the real todos of the active Space and completes one', async () => {
    const user = userEvent.setup();
    await renderPanel();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(screen.getByRole('button', { name: 'All (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Space: Work/ })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Review intern PR: checkout form' }));
    expect(invoke).toHaveBeenCalledWith('todos_set_done', expect.anything());
  });

  it('lies a little crooked when it is not focused and straightens when it is', async () => {
    await renderPanel();
    const sheet = screen.getByRole('heading', { name: 'Todos' }).closest('div[style]');
    expect(sheet).toHaveStyle({ transform: 'rotate(0deg)' });

    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(sheet).toHaveStyle({ transform: 'rotate(-1.2deg)' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(sheet).toHaveStyle({ transform: 'rotate(0deg)' });
  });

  it('stays straight when Reduce Motion is on', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      await renderPanel();
      const sheet = screen.getByRole('heading', { name: 'Todos' }).closest('div[style]');
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      expect(sheet).toHaveStyle({ transform: 'rotate(0deg)' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps names, roles and ids on every tab, in English and in Indonesian', async () => {
    const user = userEvent.setup();
    await renderPanel();
    expectAccessible();
    for (const tab of ['Notes', 'Docs']) {
      await user.click(screen.getByRole('tab', { name: tab }));
      await act(async () => {});
      expectAccessible();
    }
    await act(() => i18n.changeLanguage('id'));
    expectAccessible();
  });

  describe('after a scan from the shortcut', () => {
    const scanFromShortcut = async () => {
      await renderPanel();
      invoke.mockClear();
      await act(async () => {
        listeners.get('capture://start')?.({});
      });
      await act(async () => {});
    };

    it('says that text was copied in the island and leaves the panel alone', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      captureOutcome = {
        text: 'Payment failed\nfor order 2041',
        codes: [],
        copied: 'text',
        recognizeMs: 5,
      };
      await scanFromShortcut();
      expect(invoke).toHaveBeenCalledWith('island_show', {
        title: 'Text copied',
        detail: 'Payment failed',
      });
      expect(invoke).not.toHaveBeenCalledWith('sticky_show');
    });

    it('brings the panel up when there is a link to open', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      captureOutcome = {
        text: '',
        codes: [{ payload: 'https://pewit.dev', symbology: 'QR' }],
        copied: 'code',
        recognizeMs: 5,
      };
      await scanFromShortcut();
      expect(invoke).toHaveBeenCalledWith('sticky_show');
      expect(invoke).not.toHaveBeenCalledWith('island_show', expect.anything());
    });

    it('brings the panel up when nothing was copied', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      captureOutcome = { text: 'abc', codes: [], copied: 'skipped', recognizeMs: 5 };
      await scanFromShortcut();
      expect(invoke).toHaveBeenCalledWith('sticky_show');
    });

    it('shows no notice when the panel is in use: its own card shows the result', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      captureOutcome = { text: 'abc', codes: [], copied: 'text', recognizeMs: 5 };
      await scanFromShortcut();
      expect(invoke).not.toHaveBeenCalledWith('island_show', expect.anything());
      expect(invoke).not.toHaveBeenCalledWith('sticky_show');
      expect(await screen.findByText('Text copied')).toBeInTheDocument();
    });
  });

  it('has a resize grip that can be reached with the keyboard', async () => {
    await renderPanel();
    const grip = screen.getByRole('button', { name: /Resize/ });
    grip.focus();
    expect(grip).toHaveFocus();
  });

  it('renders Indonesian labels', async () => {
    await i18n.changeLanguage('id');
    await renderPanel();
    expect(screen.getByRole('button', { name: 'Sembunyikan (Esc)' })).toBeInTheDocument();
  });
});
