import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { App } from './App';

const invoke = vi.fn((command: string): Promise<unknown> => {
  if (command === 'shortcut_state') {
    return Promise.resolve({ shortcut: 'Control+Alt+Space', active: true });
  }
  if (command === 'login_state') return Promise.resolve({ enabled: false, available: true });
  return Promise.resolve(null);
});
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string) => invoke(command),
}));

async function renderApp() {
  render(<App />);
  await act(async () => {});
}

describe('App (settings window)', () => {
  beforeEach(async () => {
    invoke.mockClear();
    await i18n.changeLanguage('en');
  });

  it('renders the name and tagline from translations', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Pewit' })).toBeInTheDocument();
    expect(screen.getByText('A quiet place for the small things of work.')).toBeInTheDocument();
  });

  it('forces a theme through the data-theme attribute and returns to system', async () => {
    const user = userEvent.setup();
    await renderApp();
    const root = document.documentElement;

    await user.click(screen.getByRole('button', { name: 'Ink' }));
    expect(root).toHaveAttribute('data-theme', 'ink');

    await user.click(screen.getByRole('button', { name: 'Paper' }));
    expect(root).toHaveAttribute('data-theme', 'paper');

    await user.click(screen.getByRole('button', { name: 'System' }));
    expect(root).not.toHaveAttribute('data-theme');
  });

  it('switches language to Indonesian', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.click(screen.getByRole('button', { name: 'Indonesia' }));
    expect(screen.getByText('Pintasan global')).toBeInTheDocument();
  });
});
