import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { StickyPanel } from './StickyPanel';

const invoke = vi.fn((command: string): Promise<unknown> => {
  if (command === 'sticky_state') {
    return Promise.resolve({
      pinned: true,
      width: 360,
      height: 480,
      minWidth: 300,
      minHeight: 320,
      maxWidth: 720,
      maxHeight: 900,
    });
  }
  return Promise.resolve(null);
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string) => invoke(command),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: () => Promise.resolve(() => {}),
}));

async function renderPanel() {
  render(<StickyPanel />);
  await act(async () => {});
}

describe('StickyPanel', () => {
  beforeEach(async () => {
    invoke.mockClear();
    await i18n.changeLanguage('en');
  });

  it('shows the todos with the pin on, and can be hidden', async () => {
    const user = userEvent.setup();
    await renderPanel();

    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Let other windows cover it' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Hide (Esc)' }));
    expect(invoke).toHaveBeenCalledWith('sticky_hide');
  });

  it('checks a todo and updates the count', async () => {
    const user = userEvent.setup();
    await renderPanel();
    expect(screen.getByText('2 left')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Review intern PR: checkout form' }));
    expect(screen.getByText('1 left')).toBeInTheDocument();
  });

  it('lies a little crooked when it is not focused and straightens when it is', async () => {
    await renderPanel();
    const sheet = screen.getByRole('heading', { name: 'Today' }).closest('div[style]');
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
