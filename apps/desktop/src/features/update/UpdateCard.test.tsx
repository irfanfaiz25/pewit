import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { UpdaterState } from '@/lib/ipc/updater';
import { UpdateBanner } from './UpdateBanner';
import { UpdateCard } from './UpdateCard';
import type { Updater } from './useUpdater';

const release = { version: '1.0.0-beta.15', notes: '### Added\n\n- Timer on the island: a tab.' };

function updater(patch: Partial<UpdaterState> = {}): Updater {
  return {
    state: {
      configured: true,
      auto: true,
      channel: 'beta',
      currentVersion: '1.0.0-beta.14',
      lastCheckedAt: null,
      available: release,
      skipped: false,
      phase: { kind: 'idle' },
      whatsNew: null,
      ...patch,
    },
    reload: vi.fn().mockResolvedValue(undefined),
    install: vi.fn(),
    skip: vi.fn(),
    seen: vi.fn(),
    turnOnDaily: vi.fn(),
  };
}

describe('the update in the notch (D-141)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('lists what is new and installs on the click', async () => {
    const user = userEvent.setup();
    const api = updater();
    render(<UpdateCard updater={api} onClose={vi.fn()} focusable />);
    expect(screen.getByText('Timer on the island')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Install and restart' }));
    expect(api.install).toHaveBeenCalled();
  });

  it('skips the version or leaves it for later', async () => {
    const user = userEvent.setup();
    const api = updater();
    const onClose = vi.fn();
    render(<UpdateCard updater={api} onClose={onClose} focusable />);
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(api.skip).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Skip this version' }));
    expect(api.skip).toHaveBeenCalledWith('1.0.0-beta.15');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('offers another try after a failure', () => {
    render(
      <UpdateCard
        updater={updater({ phase: { kind: 'failed', error: 'network' } })}
        onClose={vi.fn()}
        focusable
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/could not reach/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says once that the update is done, with the changes on request', async () => {
    const user = userEvent.setup();
    const api = updater({ available: null, whatsNew: release });
    render(<UpdateCard updater={api} onClose={vi.fn()} focusable />);
    expect(screen.queryByText('Timer on the island')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'See changes' }));
    expect(screen.getByText('Timer on the island')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start using it' }));
    expect(api.seen).toHaveBeenCalled();
  });

  it('keeps a line on Home until the version is skipped', () => {
    const { rerender } = render(<UpdateBanner updater={updater()} onOpen={vi.fn()} focusable />);
    expect(screen.getByText('Pewit 1.0.0-beta.15 is ready')).toBeInTheDocument();
    rerender(<UpdateBanner updater={updater({ skipped: true })} onOpen={vi.fn()} focusable />);
    expect(screen.queryByText('Pewit 1.0.0-beta.15 is ready')).not.toBeInTheDocument();
  });
});
