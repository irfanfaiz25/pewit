import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { SETTINGS_SECTIONS } from './settingsSections';
import type { PanelMode, SettingsApi } from '@/lib/ipc/settings';
import type { Appearance, AppearanceApi } from '@/lib/ipc/appearance';
import { NotchSection } from './NotchSection';
import { GeneralSection } from './GeneralSection';
import { ShortcutsSection } from './ShortcutsSection';
import { useAppearanceSettings } from './useAppearance';
import { displayShortcut, shortcutFromKey } from './shortcut';
import { useSettings } from './useSettings';

const key = (
  code: string,
  mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {},
) => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('shortcut text', () => {
  it('writes modifiers in a fixed order, then the key', () => {
    expect(shortcutFromKey(key('Space', { altKey: true, ctrlKey: true }))).toBe(
      'Control+Alt+Space',
    );
    expect(shortcutFromKey(key('KeyK', { metaKey: true, shiftKey: true }))).toBe('Shift+Command+K');
    expect(shortcutFromKey(key('Digit5', { ctrlKey: true }))).toBe('Control+5');
    expect(shortcutFromKey(key('F6', { altKey: true }))).toBe('Alt+F6');
  });

  it('waits while only modifiers are held', () => {
    expect(shortcutFromKey(key('ControlLeft', { ctrlKey: true }))).toBeNull();
    expect(shortcutFromKey(key('MetaRight', { metaKey: true }))).toBeNull();
    expect(shortcutFromKey(key('CapsLock'))).toBeNull();
  });

  it('shows the Mac symbols', () => {
    expect(displayShortcut('Control+Alt+Space')).toBe('⌃⌥Space');
    expect(displayShortcut('Shift+Command+ArrowUp')).toBe('⇧⌘↑');
  });
});

function makeApi(overrides: Partial<SettingsApi> = {}): SettingsApi {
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
      Promise.resolve({ mode: 'auto' as const, restartNeeded: false, hasNotch: true }),
    ),
    panelModeSet: vi.fn((mode: PanelMode) =>
      Promise.resolve({ mode, restartNeeded: mode !== 'auto', hasNotch: true }),
    ),
    ...overrides,
  };
}

function makeAppearanceApi(
  initial: Appearance = { theme: 'system', language: 'auto', markdownMarks: 'editing' },
) {
  return {
    get: vi.fn(() => Promise.resolve(initial)),
    set: vi.fn((next: Appearance) => Promise.resolve(next)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } satisfies AppearanceApi;
}

/** The settings tabs of `useSettings`; `only` shows one of them (they share one error line each). */
function Harness({
  api,
  appearanceApi = makeAppearanceApi(),
  only,
}: {
  api: SettingsApi;
  appearanceApi?: AppearanceApi;
  only?: 'shortcuts' | 'general' | 'notch';
}) {
  const settings = useSettings(api);
  const appearance = useAppearanceSettings(appearanceApi);
  return (
    <>
      {(only ?? 'shortcuts') === 'shortcuts' && <ShortcutsSection settings={settings} />}
      {(only ?? 'general') === 'general' && (
        <GeneralSection settings={settings} appearance={appearance} />
      )}
      {(only ?? 'notch') === 'notch' && <NotchSection settings={settings} />}
    </>
  );
}

describe('settings sections', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each(['en', 'id'])('names every section and its search words in %s', async (language) => {
    await i18n.changeLanguage(language);
    for (const { id } of SETTINGS_SECTIONS) {
      expect(i18n.exists(`settings.tabs.${id}`), `settings.tabs.${id}`).toBe(true);
      expect(i18n.exists(`settings.keywords.${id}`), `settings.keywords.${id}`).toBe(true);
    }
  });

  it('records a new shortcut and saves it', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} />);
    const button = await screen.findByRole('button', { name: 'Panel shortcut' });
    await waitFor(() => expect(button).toHaveTextContent('⌃⌥Space'));

    await user.click(button);
    expect(button).toHaveTextContent('Press the keys…');
    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}');
    expect(api.shortcutSet).toHaveBeenCalledWith('Control+Shift+K');
    await waitFor(() => expect(button).toHaveTextContent('⌃⇧K'));
  });

  it('cancels with Escape without saving', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} />);
    const button = await screen.findByRole('button', { name: 'Panel shortcut' });
    await user.click(button);
    await user.keyboard('{Escape}');
    expect(api.shortcutSet).not.toHaveBeenCalled();
    await waitFor(() => expect(button).toHaveTextContent('⌃⌥Space'));
  });

  it('explains why a shortcut was refused and keeps the old one', async () => {
    const api = makeApi({ shortcutSet: vi.fn(() => Promise.reject('taken')) });
    const user = userEvent.setup();
    render(<Harness api={api} only="shortcuts" />);
    const button = await screen.findByRole('button', { name: 'Panel shortcut' });
    await user.click(button);
    await user.keyboard('{Control>}j{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Another app already uses that combination.',
    );
    expect(button).toHaveTextContent('⌃⌥Space');
  });

  it('turns the alerts in the notch off and on', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const alerts = await screen.findByRole('switch', { name: 'Show alerts in the notch' });
    await waitFor(() => expect(alerts).toBeEnabled());
    expect(alerts).toBeChecked();
    await user.click(alerts);
    expect(api.islandAlertsSet).toHaveBeenCalledWith(false);
    await waitFor(() => expect(alerts).not.toBeChecked());
  });

  it('turns the status in the closed notch off and on, apart from the alerts', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const status = await screen.findByRole('switch', { name: 'Show status in the closed notch' });
    await waitFor(() => expect(status).toBeEnabled());
    expect(status).toBeChecked();
    await user.click(status);
    expect(api.islandStatusSet).toHaveBeenCalledWith(false);
    expect(api.islandAlertsSet).not.toHaveBeenCalled();
    await waitFor(() => expect(status).not.toBeChecked());
  });

  it('chooses how lively the lapwing in the notch is', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const group = await screen.findByRole('group', { name: 'The lapwing in the notch' });
    expect(within(group).getByRole('button', { name: 'Calm' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // "Show me" asks the notch to play every motion, and goes away with the bird.
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    expect(api.islandMascotPreview).toHaveBeenCalledTimes(1);
    await user.click(within(group).getByRole('button', { name: 'Off' }));
    expect(api.islandMascotSet).toHaveBeenCalledWith('off');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show me' })).toBeNull());
    await waitFor(() =>
      expect(within(group).getByRole('button', { name: 'Off' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('sets how long the notch waits before the peek opens and closes', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const open = await screen.findByRole('group', { name: 'Open the peek after' });
    const close = screen.getByRole('group', { name: 'Close the peek after' });
    expect(within(open).getByRole('button', { name: '0.1 s' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(close).getByRole('button', { name: '0.25 s' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(open).getByRole('button', { name: '0.5 s' }));
    expect(api.notchHoverSet).toHaveBeenCalledWith({ openMs: 500, closeMs: 250 });
    await waitFor(() =>
      expect(within(open).getByRole('button', { name: '0.5 s' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    // The open wait is kept when the close wait changes.
    await user.click(within(close).getByRole('button', { name: '1 s' }));
    expect(api.notchHoverSet).toHaveBeenLastCalledWith({ openMs: 500, closeMs: 1000 });
  });

  it('turns swipe to open and close off and on', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const swipe = await screen.findByRole('switch', { name: 'Swipe to open and close' });
    await waitFor(() => expect(swipe).toBeEnabled());
    expect(swipe).toBeChecked();
    await user.click(swipe);
    expect(api.notchSwipeSet).toHaveBeenCalledWith(false);
    await waitFor(() => expect(swipe).not.toBeChecked());
  });

  it('hides a dock tab and moves another, and Home cannot be touched', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const notes = await screen.findByRole('switch', { name: 'Show Notes' });
    await waitFor(() => expect(notes).toBeEnabled());
    expect(notes).toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Show Home' })).toBeNull();
    expect(screen.getByText('Always shown')).toBeInTheDocument();
    await user.click(notes);
    expect(api.islandModulesSet).toHaveBeenLastCalledWith({
      order: ['todos', 'notes', 'docs', 'checkin', 'findings', 'code', 'timer', 'prayer', 'music'],
      hidden: ['notes'],
    });
    await waitFor(() => expect(notes).not.toBeChecked());
    // The first tab after Home cannot go earlier; the last cannot go later.
    expect(screen.getByRole('button', { name: 'Move Todos earlier' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Music later' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Move Docs earlier' }));
    expect(api.islandModulesSet).toHaveBeenLastCalledWith({
      order: ['todos', 'docs', 'notes', 'checkin', 'findings', 'code', 'timer', 'prayer', 'music'],
      hidden: ['notes'],
    });
  });

  it('turns launch at login on', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} />);
    const box = await screen.findByRole('switch', { name: 'Open Pewit at login' });
    await waitFor(() => expect(box).toBeEnabled());
    await user.click(box);
    expect(api.loginSet).toHaveBeenCalledWith(true);
    await waitFor(() => expect(box).toHaveAttribute('aria-checked', 'true'));
  });

  it('disables launch at login in a development build', async () => {
    const api = makeApi({
      loginState: vi.fn(() => Promise.resolve({ enabled: false, available: false })),
    });
    render(<Harness api={api} />);
    expect(await screen.findByText('Not available in development builds.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Open Pewit at login' })).toBeDisabled();
  });
});

describe('the switch for Touch ID (D-210)', () => {
  it('stays as it is after a no, and says why when it cannot be turned on', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useSettings(api));
    await waitFor(() => expect(result.current.secretAsk).toBe(true));
    const refuse = async (on: boolean, why: string) => {
      vi.mocked(api.secretAskSet).mockRejectedValueOnce({ code: 'secret', why });
      await act(() => result.current.setSecretAsk(on));
    };
    await refuse(false, 'cancelled');
    expect([result.current.secretAsk, result.current.error]).toEqual([true, null]);
    await refuse(false, 'unavailable');
    expect([result.current.secretAsk, result.current.error]).toEqual([true, 'secrets_closed']);
    await act(() => result.current.setSecretAsk(false));
    expect([result.current.secretAsk, result.current.error]).toEqual([false, null]);
    await refuse(true, 'no_password');
    expect([result.current.secretAsk, result.current.error]).toEqual([false, 'no_password']);
  });
});

describe('useSettings', () => {
  it('reports a failed load as an unknown error', async () => {
    const api = makeApi({ shortcutState: vi.fn(() => Promise.reject(new Error('boom'))) });
    const { result } = renderHook(() => useSettings(api));
    await act(async () => {});
    expect(result.current.error).toBe('unknown');
  });
});

describe('panel mode setting', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the saved mode and saves a new one, then says a restart is needed', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    const auto = await screen.findByRole('button', { name: 'Automatic' });
    expect(auto).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/applies the next time Pewit starts/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Both' }));
    expect(api.panelModeSet).toHaveBeenCalledWith('both');
    expect(await screen.findByText('Saved. Restart Pewit to apply it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers every panel, including the notch one, on a Mac without a notch', async () => {
    const api = makeApi({
      panelModeGet: vi.fn(() =>
        Promise.resolve({ mode: 'auto' as const, restartNeeded: false, hasNotch: false }),
      ),
    });
    render(<Harness api={api} />);
    await screen.findByRole('button', { name: 'Automatic' });
    expect(screen.getByRole('button', { name: 'Sticky' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Both' })).toBeInTheDocument();
  });

  it('offers glass or solid black for the open panel (D-167)', async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<Harness api={api} only="notch" />);
    const group = await screen.findByRole('group', { name: 'Background' });
    expect(within(group).getByRole('button', { name: 'Glass' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(group).getByRole('button', { name: 'Solid' }));
    expect(api.notchBackgroundSet).toHaveBeenCalledWith('solid');
    await waitFor(() =>
      expect(within(group).getByRole('button', { name: 'Solid' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('lets a Mac without a notch choose between a floating and an attached notch, and no other Mac', async () => {
    const without = makeApi({
      panelModeGet: vi.fn(() =>
        Promise.resolve({ mode: 'notch' as const, restartNeeded: false, hasNotch: false }),
      ),
    });
    const user = userEvent.setup();
    const first = render(<Harness api={without} only="notch" />);
    const group = await screen.findByRole('group', { name: 'The notch on this Mac' });
    expect(within(group).getByRole('button', { name: 'Floating' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(group).getByRole('button', { name: 'Attached' }));
    expect(without.notchStyleSet).toHaveBeenCalledWith('attached');
    await waitFor(() =>
      expect(within(group).getByRole('button', { name: 'Attached' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    first.unmount();
    // A Mac with a hardware notch has nothing to choose.
    render(<Harness api={makeApi()} only="notch" />);
    await screen.findByRole('group', { name: 'Open the peek after' });
    expect(screen.queryByRole('group', { name: 'The notch on this Mac' })).toBeNull();
  });

  it('keeps the old mode and shows an error when saving fails', async () => {
    const api = makeApi({ panelModeSet: vi.fn(() => Promise.reject('save_failed')) });
    render(<Harness api={api} only="general" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sticky' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/./);
    expect(screen.getByRole('button', { name: 'Automatic' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('a shortcut that is not working', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  const inactive = () =>
    makeApi({
      shortcutState: vi.fn(() => Promise.resolve({ shortcut: 'Control+Alt+Space', active: false })),
    });

  it('is said in Settings, not only in a log', async () => {
    render(<Harness api={inactive()} />);
    expect(await screen.findByText(/This shortcut is not working/)).toBeInTheDocument();
    expect(screen.getByText(/This shortcut is not working/)).toHaveAttribute('role', 'alert');
  });

  it('says nothing when it works', async () => {
    render(<Harness api={makeApi()} />);
    const button = await screen.findByRole('button', { name: 'Panel shortcut' });
    await waitFor(() => expect(button).toHaveTextContent('⌃⌥Space'));
    expect(screen.queryByText(/This shortcut is not working/)).toBeNull();
  });

  it('goes away once another shortcut is accepted', async () => {
    const user = userEvent.setup();
    render(<Harness api={inactive()} />);
    const button = await screen.findByRole('button', { name: 'Panel shortcut' });
    await screen.findByText(/This shortcut is not working/);
    await user.click(button);
    await user.keyboard('{Control>}{Alt>}k{/Alt}{/Control}');
    await waitFor(() => expect(screen.queryByText(/This shortcut is not working/)).toBeNull());
  });

  it('is known by the hook', async () => {
    const api = inactive();
    const { result } = renderHook(() => useSettings(api));
    expect(result.current.shortcutActive).toBeNull();
    await act(async () => {});
    expect(result.current.shortcutActive).toBe(false);
  });
});

describe('capture settings', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the capture shortcut and the auto-copy switch as they are saved', async () => {
    const api = makeApi({ autoCopyGet: vi.fn(() => Promise.resolve(false)) });
    render(<Harness api={api} />);
    const shortcut = await screen.findByRole('button', { name: 'Read the screen shortcut' });
    // The button is there before the saved shortcut has loaded.
    await waitFor(() => expect(shortcut).toHaveTextContent('⌃⌥C'));
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Copy what is read' })).not.toBeChecked(),
    );
  });

  it('turns auto-copy on and off through the native side', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    const toggle = await screen.findByRole('switch', { name: 'Copy what is read' });
    await waitFor(() => expect(toggle).toBeChecked());
    await userEvent.click(toggle);
    await waitFor(() => expect(api.autoCopySet).toHaveBeenCalledWith(false));
    await waitFor(() => expect(toggle).not.toBeChecked());
  });

  it('records a new capture shortcut separately from the panel shortcut', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Read the screen shortcut' }));
    await userEvent.keyboard('{Control>}{Alt>}k{/Alt}{/Control}');
    await waitFor(() => expect(api.captureShortcutSet).toHaveBeenCalledWith('Control+Alt+K'));
    expect(api.shortcutSet).not.toHaveBeenCalled();
  });

  it('changes the shortcut of a new note, turns it off, and then has nothing to turn off', async () => {
    const api = makeApi();
    render(<Harness api={api} only="shortcuts" />);
    const field = await screen.findByRole('button', { name: 'New note shortcut' });
    await waitFor(() => expect(field).toHaveTextContent('⌃⌥N'));
    const off = screen.getByRole('button', { name: 'Turn off: New note shortcut' });
    await userEvent.click(off);
    expect(api.newNoteShortcutSet).toHaveBeenCalledWith('');
    expect(field).toHaveTextContent('Not set');
    expect(off).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();

    await userEvent.click(field);
    await userEvent.keyboard('{Control>}{Shift>}[KeyJ]{/Shift}{/Control}');
    expect(api.newNoteShortcutSet).toHaveBeenLastCalledWith('Control+Shift+J');
    // The panel and the capture always have one; a new note and a finding can be off.
    expect(screen.getAllByRole('button', { name: /^Turn off/ })).toHaveLength(2);
  });

  it('warns when the capture shortcut is not working', async () => {
    const api = makeApi({
      captureShortcutState: vi.fn(() =>
        Promise.resolve({ shortcut: 'Control+Alt+C', active: false }),
      ),
    });
    render(<Harness api={api} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This shortcut is not working');
  });
});

describe('appearance settings', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the saved look and language and saves a change', async () => {
    const appearanceApi = makeAppearanceApi({
      theme: 'ink',
      language: 'id',
      markdownMarks: 'editing',
    });
    render(<Harness api={makeApi()} appearanceApi={appearanceApi} />);
    const ink = await screen.findByRole('button', { name: 'Ink' });
    expect(ink).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Indonesia' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Paper' }));
    expect(appearanceApi.set).toHaveBeenCalledWith({
      theme: 'paper',
      language: 'id',
      markdownMarks: 'editing',
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Paper' })).toHaveAttribute('aria-pressed', 'true'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(appearanceApi.set).toHaveBeenLastCalledWith({
      theme: 'paper',
      language: 'en',
      markdownMarks: 'editing',
    });
  });

  it('saves the Markdown marks choice with the look', async () => {
    const appearanceApi = makeAppearanceApi();
    render(<Harness api={makeApi()} appearanceApi={appearanceApi} />);
    const editing = await screen.findByRole('button', { name: 'While editing' });
    expect(editing).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Never' }));
    expect(appearanceApi.set).toHaveBeenLastCalledWith({
      theme: 'system',
      language: 'auto',
      markdownMarks: 'never',
    });
  });

  it('keeps the old choice and says so when it cannot be saved', async () => {
    const appearanceApi = {
      ...makeAppearanceApi(),
      set: vi.fn(() => Promise.reject('save_failed')),
    };
    render(<Harness api={makeApi()} appearanceApi={appearanceApi} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ink' }));
    expect(await screen.findByText('Pewit could not save that. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  });
});
