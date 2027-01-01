import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { App } from './App';

/** What the first-run setup answers; a test sets it to false for a fresh install. */
let onboardingDone = true;
/** Links agents asked for that wait for an answer (14E). */
let approvals: unknown[] = [];

const invoke = vi.fn((command: string, args?: unknown): Promise<unknown> => {
  if (command === 'shortcut_state') {
    return Promise.resolve({ shortcut: 'Control+Alt+Space', active: true });
  }
  if (command === 'capture_shortcut_state') {
    return Promise.resolve({ shortcut: 'Control+Alt+C', active: true });
  }
  if (command === 'new_note_shortcut_state') {
    return Promise.resolve({ shortcut: 'Control+Alt+N', active: true });
  }
  if (command === 'finding_shortcut_state') {
    return Promise.resolve({ shortcut: 'Control+Alt+B', active: true });
  }
  if (command === 'capture_auto_copy_get') return Promise.resolve(true);
  if (command === 'todo_time_reminder_get') return Promise.resolve(true);
  if (command === 'checkin_templates_list') return Promise.resolve([]);
  if (command === 'onboarding_done') return Promise.resolve(onboardingDone);
  if (command === 'login_state') return Promise.resolve({ enabled: false, available: true });
  if (command === 'appearance_get') {
    return Promise.resolve({ theme: 'system', language: 'auto', markdownMarks: 'editing' });
  }
  if (command === 'appearance_set') {
    return Promise.resolve((args as { appearance: unknown }).appearance);
  }
  if (command === 'docs_folder_state') {
    return Promise.resolve({
      path: '/docs',
      isDefault: true,
      available: true,
      restartNeeded: false,
      nextPath: null,
    });
  }
  if (command === 'backups_list') return Promise.resolve([]);
  if (command === 'agents_enabled') return Promise.resolve(false);
  if (command === 'agent_approvals_list') return Promise.resolve(approvals);
  if (command === 'agents_news') return Promise.resolve(false);
  if (command === 'agents_list' || command === 'agent_activity_list') return Promise.resolve([]);
  if (command === 'app_about') {
    return Promise.resolve({
      name: 'Pewit',
      version: '0.1.0',
      development: false,
      dataDir: '/data',
      docsDir: '/docs',
      logsDir: '/data/logs',
      crashReports: 0,
    });
  }
  return Promise.resolve(null);
});
const handlers = new Map<string, (event: { payload: unknown }) => void>();
vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, callback: (event: { payload: unknown }) => void) => {
    handlers.set(name, callback);
    return Promise.resolve(() => handlers.delete(name));
  },
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: unknown) => invoke(command, args),
}));

async function renderApp() {
  render(<App />);
  await act(async () => {});
}

describe('App (settings window)', () => {
  beforeEach(async () => {
    invoke.mockClear();
    onboardingDone = true;
    await i18n.changeLanguage('en');
  });

  it('starts with its sections, and keeps the welcome for the setup', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toHaveClass('sr-only');
    expect(screen.queryByText('A quiet place for the small things of work.')).toBeNull();
  });

  const item = (name: string) => screen.getByRole('button', { name });

  it('shows the sections in a sidebar, General first, and moves between them with the arrow keys', async () => {
    const user = userEvent.setup();
    await renderApp();
    expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeInTheDocument();
    expect(item('General')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'General' })).toBeInTheDocument();

    item('General').focus();
    await user.keyboard('{ArrowDown}');
    expect(item('Notch')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('switch', { name: 'Show alerts in the notch' })).toBeVisible();
    await user.keyboard('{ArrowDown}');
    expect(item('Shortcuts')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('button', { name: 'Panel shortcut' })).toBeInTheDocument();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(item('General')).toHaveAttribute('aria-current', 'page');
    await user.keyboard('{End}');
    expect(item('About')).toHaveAttribute('aria-current', 'page');

    expect(await screen.findByText(/Pewit 0\.1\.0/)).toBeInTheDocument();
    await user.click(item('Docs and data'));
    expect(await screen.findByRole('button', { name: 'Back up now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export everything…' })).toBeInTheDocument();
    expect(await screen.findByText('/docs')).toBeInTheDocument();
  });

  it('opens on the section it is asked for, and goes to one when it is open already', async () => {
    window.history.replaceState(null, '', '?section=prayer');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Prayer times' })).toBeVisible();
    window.history.replaceState(null, '', '/');
    await act(async () => handlers.get('settings://section')?.({ payload: 'music' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Music' })).toBeVisible();
    // A name that is no section changes nothing.
    await act(async () => handlers.get('settings://section')?.({ payload: 'nothing' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Music' })).toBeVisible();
  });

  it('finds a section by its name or a keyword, and opens the first match with Enter', async () => {
    const user = userEvent.setup();
    await renderApp();
    const search = screen.getByRole('searchbox', { name: 'Search settings' });
    await user.type(search, 'backup');
    expect(screen.getByRole('button', { name: 'Docs and data' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'General' })).toBeNull();
    await user.keyboard('{Enter}');
    expect(item('Docs and data')).toHaveAttribute('aria-current', 'page');

    await user.clear(search);
    await user.type(search, 'zzzz');
    expect(screen.getByText('No section matches.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(screen.getByRole('button', { name: 'General' })).toBeInTheDocument();
  });

  it('focuses the search with Command-F', async () => {
    const user = userEvent.setup();
    await renderApp();
    item('General').focus();
    await user.keyboard('{Meta>}f{/Meta}');
    expect(screen.getByRole('searchbox', { name: 'Search settings' })).toHaveFocus();
  });

  it('says where AI access stands under its title', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(item('AI access'));
    expect(await screen.findByText('Allow AI agents: off')).toBeInTheDocument();
  });

  it('resets General only after it is confirmed, and Cancel leaves it alone', async () => {
    const user = userEvent.setup();
    await renderApp();
    expect(screen.queryByRole('button', { name: 'Reset this section' })).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Reset this section' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(invoke).not.toHaveBeenCalledWith('appearance_set', expect.anything());

    await user.click(screen.getByRole('button', { name: 'Reset this section' }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(invoke).toHaveBeenCalledWith('appearance_set', {
      appearance: { theme: 'system', language: 'auto', markdownMarks: 'editing' },
    });
  });

  it('resets every setting of the notch, also its tabs', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(item('Notch'));
    await user.click(screen.getByRole('button', { name: 'Reset this section' }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    const called = invoke.mock.calls.map(([command]) => command);
    for (const command of [
      'notch_background_set',
      'notch_style_set',
      'island_alerts_set',
      'island_status_set',
      'island_mascot_set',
      'notch_hover_set',
      'notch_swipe_set',
      'island_modules_set',
    ]) {
      expect(called).toContain(command);
    }
  });

  it('offers no reset where a section has nothing to reset', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(item('About'));
    expect(screen.queryByRole('button', { name: 'Reset this section' })).toBeNull();
  });

  it('brings AI access forward when an agent asks to share something', async () => {
    approvals = [
      {
        id: 'r1',
        agentId: 'a1',
        agentName: 'APX',
        kind: 'doc',
        itemId: 'd1',
        title: 'Plan',
        todos: [],
        bytes: 100,
        days: 1,
        requestedAt: Date.now(),
        expiresAt: Date.now() + 120_000,
        state: { state: 'waiting' },
      },
    ];
    try {
      await renderApp();
      // The page is chosen a moment after the window shows.
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'AI access' })).toHaveAttribute(
          'aria-current',
          'page',
        ),
      );
      expect(screen.getByRole('button', { name: 'Deny' })).toBeInTheDocument();
    } finally {
      approvals = [];
    }
  });

  it('saves the look through the native side and applies it here', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(await screen.findByRole('button', { name: 'Ink' }));
    expect(invoke).toHaveBeenCalledWith('appearance_set', {
      appearance: { theme: 'ink', language: 'auto', markdownMarks: 'editing' },
    });
  });

  it('shows the app in Indonesian when that is chosen', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(await screen.findByRole('button', { name: 'Indonesia' }));
    await i18n.changeLanguage('id');
    expect(screen.getByRole('button', { name: 'Pintasan' })).toBeInTheDocument();
  });

  it('shows the first-run setup instead of Settings on a fresh install, and Settings after it', async () => {
    onboardingDone = false;
    const user = userEvent.setup();
    await renderApp();
    expect(await screen.findByText('Step 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome to Pewit' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Skip setup' }));
    expect(await screen.findByRole('navigation')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('onboarding_finish', undefined);
  });

  it('goes straight to Settings when the setup was done', async () => {
    await renderApp();
    expect(await screen.findByRole('navigation')).toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 3')).toBeNull();
  });

  describe('accessibility', () => {
    it.each([
      ['General', /Open Pewit at login/],
      ['Notch', /Swipe to open/],
      ['Shortcuts', /Panel shortcut/],
      ['Docs and data', /Back up now/],
      ['About', /Pewit 0\.1\.0/],
    ])('keeps names, roles and ids in the %s section', async (tab, ready) => {
      const user = userEvent.setup();
      await renderApp();
      await user.click(await screen.findByRole('button', { name: tab }));
      await screen.findAllByText(ready);
      expectAccessible();
    });

    it('keeps them in the first-run setup, in English and in Indonesian', async () => {
      onboardingDone = false;
      await renderApp();
      expect(await screen.findByText('Step 1 of 3')).toBeInTheDocument();
      expectAccessible();
      await act(() => i18n.changeLanguage('id'));
      expectAccessible();
    });
  });
});
