import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { App } from './App';

describe('App (foundation)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('renders the name and tagline from translations', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Pewit' })).toBeInTheDocument();
    expect(screen.getByText('A quiet place for the small things of work.')).toBeInTheDocument();
  });

  it('forces a theme through the data-theme attribute and returns to system', async () => {
    const user = userEvent.setup();
    render(<App />);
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
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Indonesia' }));
    expect(screen.getByText('Hari ini')).toBeInTheDocument();
  });

  it('toggles the sample todo with the keyboard-accessible checkbox', async () => {
    const user = userEvent.setup();
    render(<App />);
    const checkbox = screen.getByRole('checkbox', { name: 'Review intern PR: checkout form' });

    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    await user.click(checkbox);
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
  });
});
