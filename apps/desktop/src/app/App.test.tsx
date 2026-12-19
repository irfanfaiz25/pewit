import { act, render, screen } from '@testing-library/react';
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
  if (command === 'agent_approvals_list') return Promise.resolve(approvals);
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

  it('renders the name and tagline from translations', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Pewit' })).toBeInTheDocument();
    expect(screen.getByText('A quiet place for the small things of work.')).toBeInTheDocument();
  });

  it('shows the sections as tabs, General first, and moves between them with the arrow keys', async () => {
    const user = userEvent.setup();
    await renderApp();
    const general = screen.getByRole('tab', { name: 'General' });
    expect(general).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'settings-tab-general');

    general.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Check-in' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: /Add a daily standup/ })).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: 'Global shortcut' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'About' }));
    expect(await screen.findByText(/Pewit 0\.1\.0/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Data' }));
    expect(await screen.findByRole('button', { name: 'Back up now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export everything…' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Docs' }));
    expect(await screen.findByText('/docs')).toBeInTheDocument();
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
        bytes: 100,
        days: 1,
        requestedAt: Date.now(),
        expiresAt: Date.now() + 120_000,
        state: { state: 'waiting' },
      },
    ];
    try {
      await renderApp();
      expect(await screen.findByRole('tab', { name: 'AI access' })).toHaveAttribute(
        'aria-selected',
        'true',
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
    expect(screen.getByRole('tab', { name: 'Pintasan' })).toBeInTheDocument();
  });

  it('shows the first-run setup instead of Settings on a fresh install, and Settings after it', async () => {
    onboardingDone = false;
    const user = userEvent.setup();
    await renderApp();
    expect(await screen.findByText('Step 1 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Skip setup' }));
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('onboarding_finish', undefined);
  });

  it('goes straight to Settings when the setup was done', async () => {
    await renderApp();
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 3')).toBeNull();
  });

  describe('accessibility', () => {
    it.each([
      ['General', /^Ink$/],
      ['Shortcuts', /Global shortcut/],
      ['Docs', /\/docs/],
      ['Data', /Back up now/],
      ['About', /Pewit 0\.1\.0/],
    ])('keeps names, roles and ids on the %s tab', async (tab, ready) => {
      const user = userEvent.setup();
      await renderApp();
      await user.click(await screen.findByRole('tab', { name: tab }));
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
