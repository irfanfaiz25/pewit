import { useCallback, useEffect, useState } from 'react';
import {
  toSettingsError,
  type LoginState,
  type SettingsApi,
  type SettingsErrorCode,
} from '@/lib/ipc/settings';

export interface Settings {
  shortcut: string | null;
  login: LoginState | null;
  error: SettingsErrorCode | null;
  setShortcut: (shortcut: string) => Promise<boolean>;
  setLaunchAtLogin: (enabled: boolean) => Promise<void>;
  clearError: () => void;
}

/** The settings the user can change, read from and saved by the native side. */
export function useSettings(api: SettingsApi): Settings {
  const [shortcut, setShortcutState] = useState<string | null>(null);
  const [login, setLogin] = useState<LoginState | null>(null);
  const [error, setError] = useState<SettingsErrorCode | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.shortcutGet(), api.loginState()])
      .then(([nextShortcut, nextLogin]) => {
        if (!active) return;
        setShortcutState(nextShortcut);
        setLogin(nextLogin);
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

  return {
    shortcut,
    login,
    error,
    setShortcut,
    setLaunchAtLogin,
    clearError: useCallback(() => setError(null), []),
  };
}
