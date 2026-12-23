import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { UpdaterApi, UpdaterState } from '@/lib/ipc/updater';
import { UpdateSection } from './UpdateSection';

const state = (patch: Partial<UpdaterState> = {}): UpdaterState => ({
  configured: true,
  auto: false,
  channel: 'beta',
  currentVersion: '1.0.0-beta.3',
  lastCheckedAt: null,
  available: null,
  skipped: false,
  phase: { kind: 'idle' },
  whatsNew: null,
  ...patch,
});

function makeApi(patch: Partial<UpdaterApi> = {}): UpdaterApi {
  return {
    state: vi.fn().mockResolvedValue(state()),
    set: vi.fn().mockImplementation((p) => Promise.resolve(state(p))),
    check: vi.fn().mockResolvedValue({ kind: 'up_to_date' }),
    install: vi.fn().mockResolvedValue(undefined),
    restart: vi.fn().mockResolvedValue(undefined),
    skip: vi.fn().mockResolvedValue(undefined),
    seen: vi.fn().mockResolvedValue(undefined),
    onChanged: vi.fn().mockResolvedValue(() => {}),
    ...patch,
  };
}

describe('UpdateSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says so and disables checking when the build has no update key', async () => {
    render(
      <UpdateSection
        api={makeApi({ state: () => Promise.resolve(state({ configured: false })) })}
      />,
    );
    expect(await screen.findByText(/cannot update itself\. Install/)).toBeInTheDocument();
    expect(screen.queryByText('Pewit is up to date.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeDisabled();
  });

  it('tells the user when Pewit is up to date', async () => {
    const user = userEvent.setup();
    render(<UpdateSection api={makeApi()} />);
    await user.click(await screen.findByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('Pewit is up to date.')).toBeInTheDocument();
  });

  const found = { version: '1.0.0-beta.4', notes: '### Added\n\n- Check-ins' };

  it('shows the version and notes, and installs only on the click, then restarts', async () => {
    const user = userEvent.setup();
    const api = makeApi({ state: vi.fn().mockResolvedValue(state({ available: found })) });
    render(<UpdateSection api={api} />);
    expect(await screen.findByText("What's new in 1.0.0-beta.4")).toBeInTheDocument();
    expect(screen.getByText('Check-ins')).toBeInTheDocument();
    expect(api.install).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Install and restart' }));
    await waitFor(() => expect(api.restart).toHaveBeenCalled());
    expect(api.install).toHaveBeenCalledTimes(1);
  });

  it('shows how far the download is and takes no second click', async () => {
    render(
      <UpdateSection
        api={makeApi({
          state: vi
            .fn()
            .mockResolvedValue(
              state({ available: found, phase: { kind: 'downloading', percent: 40 } }),
            ),
        })}
      />,
    );
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.queryByRole('button', { name: /Install/ })).not.toBeInTheDocument();
  });

  it('keeps the current version and shows a message when the signature is wrong', async () => {
    const user = userEvent.setup();
    const api = makeApi({
      state: vi
        .fn()
        .mockResolvedValueOnce(state({ available: found }))
        .mockResolvedValue(
          state({ available: found, phase: { kind: 'failed', error: 'signature' } }),
        ),
      install: vi.fn().mockRejectedValue('signature'),
    });
    render(<UpdateSection api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Install and restart' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/did not match Pewit's key/),
    );
    expect(api.restart).not.toHaveBeenCalled();
  });

  it('skips a version, and still offers to install it', async () => {
    const user = userEvent.setup();
    const api = makeApi({
      state: vi
        .fn()
        .mockResolvedValueOnce(state({ available: found }))
        .mockResolvedValue(state({ available: found, skipped: true })),
    });
    render(<UpdateSection api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Skip this version' }));
    expect(api.skip).toHaveBeenCalledWith('1.0.0-beta.4');
    expect(await screen.findByText(/^Skipped/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install and restart' })).toBeInTheDocument();
  });

  it('says it was updated, with the changes on request', async () => {
    const user = userEvent.setup();
    render(
      <UpdateSection
        api={makeApi({ state: vi.fn().mockResolvedValue(state({ whatsNew: found })) })}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'See changes' }));
    expect(screen.getByText('Check-ins')).toBeInTheDocument();
  });

  it('shows a network error calmly', async () => {
    const user = userEvent.setup();
    render(<UpdateSection api={makeApi({ check: vi.fn().mockRejectedValue('network') })} />);
    await user.click(await screen.findByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach/);
  });

  it('starts with the daily check off and saves the switch and the channel', async () => {
    const user = userEvent.setup();
    const api = makeApi();
    render(<UpdateSection api={api} />);
    const auto = await screen.findByRole('switch', { name: 'Check once a day' });
    expect(auto).not.toBeChecked();
    await user.click(auto);
    expect(api.set).toHaveBeenCalledWith({ auto: true });
    await user.click(screen.getByRole('button', { name: 'Stable' }));
    expect(api.set).toHaveBeenCalledWith({ channel: 'stable' });
  });
});
