import { useCallback, useEffect, useState } from 'react';
import {
  toSettingsError,
  type LoginState,
  type PanelMode,
  type PanelModeState,
  type SettingsApi,
  type SettingsErrorCode,
} from '@/lib/ipc/settings';

export interface Settings {
  shortcut: string | null;
  /** False when the shortcut could not be registered, so it does nothing right now. Null until known. */
  shortcutActive: boolean | null;
  login: LoginState | null;
  panelMode: PanelModeState | null;
  error: SettingsErrorCode | null;
  setShortcut: (shortcut: string) => Promise<boolean>;
  setLaunchAtLogin: (enabled: boolean) => Promise<void>;
  setPanelMode: (mode: PanelMode) => Promise<void>;
  clearError: () => void;
}

/** The settings the user can change, read from and saved by the native side. */
export function useSettings(api: SettingsApi): Settings {
  const [shortcut, setShortcutState] = useState<string | null>(null);
  const [shortcutActive, setShortcutActive] = useState<boolean | null>(null);
  const [login, setLogin] = useState<LoginState | null>(null);
  const [panelMode, setPanelModeState] = useState<PanelModeState | null>(null);
  const [error, setError] = useState<SettingsErrorCode | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.shortcutState(), api.loginState(), api.panelModeGet()])
      .then(([nextShortcut, nextLogin, nextPanelMode]) => {
        if (!active) return;
        setShortcutState(nextShortcut.shortcut);
        setShortcutActive(nextShortcut.active);
        setLogin(nextLogin);
        setPanelModeState(nextPanelMode);
      })
      .catch((failure: unknown) => {
        if (active) setError(toSettingsError(failure));
      });
    return () => {
      active = false;
    };
  }, [api]);

  const setShortcut = useCallback(
    async (next: string) => {
      try {
        setShortcutState(await api.shortcutSet(next));
        // A shortcut that was saved was registered first, so it works.
        setShortcutActive(true);
        setError(null);
        return true;
      } catch (failure) {
        setError(toSettingsError(failure));
        return false;
      }
    },
    [api],
  );

  const setLaunchAtLogin = useCallback(
    async (enabled: boolean) => {
      try {
        setLogin(await api.loginSet(enabled));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setPanelMode = useCallback(
    async (mode: PanelMode) => {
      try {
        setPanelModeState(await api.panelModeSet(mode));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  return {
    shortcut,
    shortcutActive,
    login,
    panelMode,
    error,
    setShortcut,
    setLaunchAtLogin,
    setPanelMode,
    clearError: useCallback(() => setError(null), []),
  };
}
