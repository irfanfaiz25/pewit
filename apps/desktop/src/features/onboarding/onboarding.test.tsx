import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '@/features/settings/useSettings';
import i18n from '@/lib/i18n';
import type { DataApi, Space } from '@/lib/ipc/data';
import type { OnboardingApi } from '@/lib/ipc/onboarding';
import type { PanelMode, SettingsApi } from '@/lib/ipc/settings';
import { OnboardingFlow } from './OnboardingFlow';
import { useOnboarding } from './useOnboarding';

const space: Space = {
  id: 's1',
  name: 'Personal',
  color: 'butter',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
};

function makeSettingsApi(hasNotch = true, overrides: Partial<SettingsApi> = {}): SettingsApi {
  return {
    shortcutState: vi.fn(() => Promise.resolve({ shortcut: 'Control+Alt+Space', active: true })),
    shortcutSet: vi.fn((shortcut: string) => Promise.resolve(shortcut)),
    captureShortcutState: vi.fn(() => Promise.resolve({ shortcut: 'Control+Alt+C', active: true })),
    captureShortcutSet: vi.fn((shortcut: string) => Promise.resolve(shortcut)),
    newNoteShortcutState: vi.fn(() => Promise.resolve({ shortcut: 'Control+Alt+N', active: true })),
    newNoteShortcutSet: vi.fn((shortcut: string) => Promise.resolve(shortcut)),
    findingShortcutState: vi.fn(() => Promise.resolve({ shortcut: 'Control+Alt+B', active: true })),
    findingShortcutSet: vi.fn((shortcut: string) => Promise.resolve(shortcut)),
    findingsBytes: vi.fn(() => Promise.resolve(3_500_000)),
    autoCopyGet: vi.fn(() => Promise.resolve(true)),
    secretNoticeGet: vi.fn(() => Promise.resolve(true)),
    secretNoticeSet: vi.fn((enabled: boolean) => Promise.resolve(enabled)),
    secretAskGet: vi.fn(() => Promise.resolve(true)),
    secretAskSet: vi.fn((enabled: boolean) => Promise.resolve(enabled)),
    todoReminderGet: vi.fn(() => Promise.resolve(true)),
    todoReminderSet: vi.fn(() => Promise.resolve()),
    islandAlertsGet: vi.fn(() => Promise.resolve(true)),
    islandAlertsSet: vi.fn(() => Promise.resolve()),
    islandStatusGet: vi.fn(() => Promise.resolve(true)),
    islandStatusSet: vi.fn(() => Promise.resolve()),
    notchBackgroundGet: vi.fn(() => Promise.resolve('glass' as const)),
    notchBackgroundSet: vi.fn(() => Promise.resolve()),
    notchStyleGet: vi.fn(() => Promise.resolve('floating' as const)),
    notchStyleSet: vi.fn(() => Promise.resolve()),
    islandMascotGet: vi.fn(() => Promise.resolve('calm' as const)),
    islandMascotSet: vi.fn(() => Promise.resolve()),
    islandMascotPreview: vi.fn(() => Promise.resolve()),
    notchSwipeGet: vi.fn(() => Promise.resolve(true)),
    islandModulesGet: vi.fn(() => Promise.resolve({ order: [], hidden: [] })),
    islandModulesSet: vi.fn((modules) => Promise.resolve(modules)),
    notchSwipeSet: vi.fn(() => Promise.resolve()),
    notchHoverGet: vi.fn(() => Promise.resolve({ openMs: 100, closeMs: 250 })),
    notchHoverSet: vi.fn((hover: { openMs: number; closeMs: number }) =>
      Promise.resolve({ ...hover, closeMs: Math.min(hover.closeMs, 1000) }),
    ),
    autoCopySet: vi.fn((enabled: boolean) => Promise.resolve(enabled)),
    loginState: vi.fn(() => Promise.resolve({ enabled: false, available: true })),
    loginSet: vi.fn((enabled: boolean) => Promise.resolve({ enabled, available: true })),
    panelModeGet: vi.fn(() =>
      Promise.resolve({ mode: 'auto' as const, restartNeeded: false, hasNotch }),
    ),
    panelModeSet: vi.fn((mode: PanelMode) =>
      Promise.resolve({ mode, restartNeeded: mode === 'sticky' && hasNotch, hasNotch }),
    ),
    ...overrides,
  };
}

function makeDataApi(overrides: Partial<DataApi> = {}) {
  return {
    spacesList: vi.fn(() => Promise.resolve([space])),
    spacesUpdate: vi.fn(() => Promise.resolve(space)),
    ...overrides,
  } as unknown as DataApi;
}

function makeOnboardingApi(overrides: Partial<OnboardingApi> = {}) {
  return {
    isDone: vi.fn(() => Promise.resolve(false)),
    finish: vi.fn(() => Promise.resolve()),
    restart: vi.fn(() => Promise.resolve()),
    ...overrides,
  } satisfies OnboardingApi;
}

function Harness(props: {
  settingsApi?: SettingsApi;
  data?: DataApi;
  api?: OnboardingApi;
  onLeave?: () => void;
}) {
  // The fakes are made once: a new one on every render would reload everything.
  const [fallback] = useState(() => ({
    settings: makeSettingsApi(),
    data: makeDataApi(),
    onboarding: makeOnboardingApi(),
  }));
  const settings = useSettings(props.settingsApi ?? fallback.settings);
  const onboarding = useOnboarding(props.api ?? fallback.onboarding);
  return (
    <OnboardingFlow
      settings={settings}
      onboarding={onboarding}
      api={props.data ?? fallback.data}
      onLeave={props.onLeave ?? (() => {})}
    />
  );
}

const next = () => userEvent.click(screen.getByRole('button', { name: 'Next' }));

describe('useOnboarding', () => {
  it('knows whether the setup was done', async () => {
    const { result } = renderHook(() => useOnboarding(makeOnboardingApi()));
    expect(result.current.done).toBeNull();
    await waitFor(() => expect(result.current.done).toBe(false));
  });

  it('never stands in front of Settings when the answer cannot be read', async () => {
    const api = makeOnboardingApi({ isDone: vi.fn(() => Promise.reject(new Error('x'))) });
    const { result } = renderHook(() => useOnboarding(api));
    await waitFor(() => expect(result.current.done).toBe(true));
  });

  it('says whether finishing was saved', async () => {
    const api = makeOnboardingApi({ finish: vi.fn(() => Promise.reject('save_failed')) });
    const { result } = renderHook(() => useOnboarding(api));
    await act(async () => expect(await result.current.finish()).toBe(false));
  });
});

describe('OnboardingFlow', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('goes through the three steps, with the heading of each in focus', async () => {
    render(<Harness />);
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    const first = screen.getByRole('heading', { name: 'Where should Pewit live?' });
    expect(first).toHaveFocus();

    await next();
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Open it from anywhere' })).toHaveFocus();

    await next();
    expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Name your first Space' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
  });

  it('suggests Automatic and offers every panel on a Mac with a notch', async () => {
    render(<Harness />);
    const group = await screen.findByRole('radiogroup');
    expect(await screen.findAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Automatic/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(group).toHaveTextContent('Suggested');
  });

  it('offers every panel without a notch too', async () => {
    render(<Harness settingsApi={makeSettingsApi(false)} />);
    expect(await screen.findAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Notch/ })).toBeInTheDocument();
  });

  it('saves the chosen panels through the same call as Settings', async () => {
    const settingsApi = makeSettingsApi();
    render(<Harness settingsApi={settingsApi} />);
    await userEvent.click(await screen.findByRole('radio', { name: /Sticky/ }));
    expect(settingsApi.panelModeSet).toHaveBeenCalledWith('sticky');
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /Sticky/ })).toHaveAttribute('aria-checked', 'true'),
    );
  });

  it('shows the shortcut and records a new one', async () => {
    const settingsApi = makeSettingsApi();
    render(<Harness settingsApi={settingsApi} />);
    await next();
    const field = await screen.findByRole('button', { name: 'Panel shortcut' });
    await waitFor(() => expect(field).toHaveTextContent('⌃⌥Space'));
    expect(screen.getByText(/⌃⌥C reads text .* ⌃⌥N opens a new note/)).toBeInTheDocument();
    await userEvent.click(field);
    await userEvent.keyboard('{Control>}{Shift>}k{/Shift}{/Control}');
    expect(settingsApi.shortcutSet).toHaveBeenCalledWith('Control+Shift+K');
  });

  it('names the first Space, finishes, and shows the way in', async () => {
    const data = makeDataApi();
    const api = makeOnboardingApi();
    render(<Harness data={data} api={api} />);
    await next();
    await next();
    const input = await screen.findByLabelText('Name');
    await waitFor(() => expect(input).toHaveValue('Personal'));
    await userEvent.clear(input);
    await userEvent.type(input, 'Home');
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    await waitFor(() => expect(data.spacesUpdate).toHaveBeenCalledWith('s1', { name: 'Home' }));
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { name: 'You are set' })).toBeInTheDocument();
    expect(screen.getByText('Press ⌃⌥Space to open Pewit.')).toBeInTheDocument();
  });

  it('does not rename a Space whose name was not changed, and needs a name', async () => {
    const data = makeDataApi();
    render(<Harness data={data} />);
    await next();
    await next();
    const input = await screen.findByLabelText('Name');
    await waitFor(() => expect(input).toHaveValue('Personal'));
    await userEvent.clear(input);
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();
    await userEvent.type(input, 'Personal');
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByRole('heading', { name: 'You are set' });
    expect(data.spacesUpdate).not.toHaveBeenCalled();
  });

  it('offers a restart when the chosen panels need one, and Later leaves for Settings', async () => {
    const onLeave = vi.fn();
    const api = makeOnboardingApi();
    render(<Harness api={api} onLeave={onLeave} />);
    await userEvent.click(await screen.findByRole('radio', { name: /Sticky/ }));
    await screen.findByText(/Saved|Suggested/);
    await next();
    await next();
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByText(/shows the next time Pewit starts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(api.restart).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(onLeave).toHaveBeenCalled();
  });

  it('can be skipped at any step: the defaults stay and Settings opens', async () => {
    const onLeave = vi.fn();
    const data = makeDataApi();
    const api = makeOnboardingApi();
    render(<Harness data={data} api={api} onLeave={onLeave} />);
    await next();
    await userEvent.click(screen.getByRole('button', { name: 'Skip setup' }));
    await waitFor(() => expect(onLeave).toHaveBeenCalled());
    expect(api.finish).toHaveBeenCalled();
    expect(data.spacesUpdate).not.toHaveBeenCalled();
  });

  it('stays where it is and says so when finishing cannot be saved', async () => {
    const api = makeOnboardingApi({ finish: vi.fn(() => Promise.reject('save_failed')) });
    render(<Harness api={api} />);
    await next();
    await next();
    await userEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not save');
    expect(screen.queryByRole('heading', { name: 'You are set' })).toBeNull();
  });

  it('speaks Indonesian', async () => {
    await i18n.changeLanguage('id');
    render(<Harness />);
    expect(screen.getByText('Langkah 1 dari 3')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Di mana Pewit tinggal?' })).toBeInTheDocument();
  });
});
