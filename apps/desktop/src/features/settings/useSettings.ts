import { useCallback, useEffect, useState } from 'react';
import type { IslandModules } from '@/lib/ipc/islandModules';
import type { MascotMode } from '@/lib/ipc/mascot';
import type { NotchHover } from '@/lib/ipc/notchHover';
import type { NotchBackground } from '@/lib/ipc/notchGlass';
import type { NotchStyle } from '@/lib/ipc/notchStyle';
import {
  toSecretAskError,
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
  /** The shortcut that reads the screen, and whether it is working. */
  captureShortcut: string | null;
  captureShortcutActive: boolean | null;
  /** The shortcut of a new note; empty when it is off (D-153). */
  newNoteShortcut: string | null;
  newNoteShortcutActive: boolean | null;
  findingShortcut: string | null;
  findingShortcutActive: boolean | null;
  /** Whether a capture copies what it read by itself. Null until known. */
  autoCopy: boolean | null;
  /** Whether a todo's time makes a reminder by default. Null until known. */
  todoReminder: boolean | null;
  /** Whether Pewit says so when a note looks like it holds a password (D-200). Null until known. */
  secretNotice: boolean | null;
  secretAsk: boolean | null;
  /** Whether alerts show in the notch (the island). Null until known. */
  islandAlerts: boolean | null;
  /** Whether the closed notch shows a status when something needs the person. Null until known. */
  islandStatus: boolean | null;
  /** How lively the lapwing on the island is (D-125). Null until known. */
  islandMascot: MascotMode | null;
  /** How long the notch waits before the peek opens and closes (D-109). Null until known. */
  notchHover: NotchHover | null;
  /** What is behind the open panel (D-167); null until known. */
  notchBackground: NotchBackground | null;
  /** How the notch looks on a Mac without a hardware notch (D-137); null until known. */
  notchStyle: NotchStyle | null;
  /** Whether swipes open and close the notch (D-111). Null until known. */
  notchSwipe: boolean | null;
  /** Which tabs the panel shows, and in what order (D-116). Null until known. */
  islandModules: IslandModules | null;
  login: LoginState | null;
  panelMode: PanelModeState | null;
  error: SettingsErrorCode | null;
  setShortcut: (shortcut: string) => Promise<boolean>;
  setCaptureShortcut: (shortcut: string) => Promise<boolean>;
  /** An empty text turns it off. */
  setNewNoteShortcut: (shortcut: string) => Promise<boolean>;
  setFindingShortcut: (shortcut: string) => Promise<boolean>;
  setAutoCopy: (enabled: boolean) => Promise<void>;
  setTodoReminder: (enabled: boolean) => Promise<void>;
  setSecretNotice: (enabled: boolean) => Promise<void>;
  setSecretAsk: (enabled: boolean) => Promise<void>;
  setIslandAlerts: (enabled: boolean) => Promise<void>;
  setIslandStatus: (enabled: boolean) => Promise<void>;
  setIslandMascot: (mode: MascotMode) => Promise<void>;
  /** Plays every motion of the bird once in the notch. */
  previewMascot: () => Promise<void>;
  setNotchHover: (hover: NotchHover) => Promise<void>;
  setNotchBackground: (background: NotchBackground) => Promise<void>;
  setNotchStyle: (style: NotchStyle) => Promise<void>;
  setNotchSwipe: (enabled: boolean) => Promise<void>;
  setIslandModules: (modules: IslandModules) => Promise<void>;
  setLaunchAtLogin: (enabled: boolean) => Promise<void>;
  setPanelMode: (mode: PanelMode) => Promise<void>;
  clearError: () => void;
}

/** The settings the user can change, read from and saved by the native side. */
export function useSettings(api: SettingsApi): Settings {
  const [shortcut, setShortcutState] = useState<string | null>(null);
  const [shortcutActive, setShortcutActive] = useState<boolean | null>(null);
  const [captureShortcut, setCaptureShortcutState] = useState<string | null>(null);
  const [captureShortcutActive, setCaptureShortcutActive] = useState<boolean | null>(null);
  const [newNoteShortcut, setNewNoteShortcutState] = useState<string | null>(null);
  const [newNoteShortcutActive, setNewNoteShortcutActive] = useState<boolean | null>(null);
  const [findingShortcut, setFindingShortcutState] = useState<string | null>(null);
  const [findingShortcutActive, setFindingShortcutActive] = useState<boolean | null>(null);
  const [autoCopy, setAutoCopyState] = useState<boolean | null>(null);
  const [todoReminder, setTodoReminderState] = useState<boolean | null>(null);
  const [secretNotice, setSecretNoticeState] = useState<boolean | null>(null);
  const [secretAsk, setSecretAskState] = useState<boolean | null>(null);
  const [islandAlerts, setIslandAlertsState] = useState<boolean | null>(null);
  const [islandStatus, setIslandStatusState] = useState<boolean | null>(null);
  const [islandMascot, setIslandMascotState] = useState<MascotMode | null>(null);
  const [notchHover, setNotchHoverState] = useState<NotchHover | null>(null);
  const [notchBackground, setNotchBackgroundState] = useState<NotchBackground | null>(null);
  const [notchStyle, setNotchStyleState] = useState<NotchStyle | null>(null);
  const [notchSwipe, setNotchSwipeState] = useState<boolean | null>(null);
  const [islandModules, setIslandModulesState] = useState<IslandModules | null>(null);
  const [login, setLogin] = useState<LoginState | null>(null);
  const [panelMode, setPanelModeState] = useState<PanelModeState | null>(null);
  const [error, setError] = useState<SettingsErrorCode | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.shortcutState(),
      api.captureShortcutState(),
      api.newNoteShortcutState(),
      api.findingShortcutState(),
      api.autoCopyGet(),
      api.todoReminderGet(),
      api.secretNoticeGet(),
      api.secretAskGet(),
      api.islandAlertsGet(),
      api.islandStatusGet(),
      api.islandMascotGet(),
      api.notchBackgroundGet(),
      api.notchStyleGet(),
      api.notchHoverGet(),
      api.notchSwipeGet(),
      api.islandModulesGet(),
      api.loginState(),
      api.panelModeGet(),
    ])
      .then(
        ([
          nextShortcut,
          nextCapture,
          nextNewNote,
          nextFinding,
          nextAutoCopy,
          nextTodoReminder,
          nextSecretNotice,
          nextSecretAsk,
          nextIslandAlerts,
          nextIslandStatus,
          nextIslandMascot,
          nextNotchBackground,
          nextNotchStyle,
          nextNotchHover,
          nextNotchSwipe,
          nextIslandModules,
          nextLogin,
          nextPanelMode,
        ]) => {
          if (!active) return;
          setShortcutState(nextShortcut.shortcut);
          setShortcutActive(nextShortcut.active);
          setCaptureShortcutState(nextCapture.shortcut);
          setCaptureShortcutActive(nextCapture.active);
          setNewNoteShortcutState(nextNewNote.shortcut);
          setNewNoteShortcutActive(nextNewNote.active);
          setFindingShortcutState(nextFinding.shortcut);
          setFindingShortcutActive(nextFinding.active);
          setAutoCopyState(nextAutoCopy);
          setTodoReminderState(nextTodoReminder);
          setSecretNoticeState(nextSecretNotice);
          setSecretAskState(nextSecretAsk);
          setIslandAlertsState(nextIslandAlerts);
          setIslandStatusState(nextIslandStatus);
          setIslandMascotState(nextIslandMascot);
          setNotchBackgroundState(nextNotchBackground);
          setNotchStyleState(nextNotchStyle);
          setNotchHoverState(nextNotchHover);
          setNotchSwipeState(nextNotchSwipe);
          setIslandModulesState(nextIslandModules);
          setLogin(nextLogin);
          setPanelModeState(nextPanelMode);
        },
      )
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

  const setCaptureShortcut = useCallback(
    async (next: string) => {
      try {
        setCaptureShortcutState(await api.captureShortcutSet(next));
        setCaptureShortcutActive(true);
        setError(null);
        return true;
      } catch (failure) {
        setError(toSettingsError(failure));
        return false;
      }
    },
    [api],
  );

  const setNewNoteShortcut = useCallback(
    async (next: string) => {
      try {
        setNewNoteShortcutState(await api.newNoteShortcutSet(next));
        setNewNoteShortcutActive(true);
        setError(null);
        return true;
      } catch (failure) {
        setError(toSettingsError(failure));
        return false;
      }
    },
    [api],
  );

  const setFindingShortcut = useCallback(
    async (next: string) => {
      try {
        setFindingShortcutState(await api.findingShortcutSet(next));
        setFindingShortcutActive(true);
        setError(null);
        return true;
      } catch (failure) {
        setError(toSettingsError(failure));
        return false;
      }
    },
    [api],
  );

  const setAutoCopy = useCallback(
    async (enabled: boolean) => {
      try {
        setAutoCopyState(await api.autoCopySet(enabled));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setTodoReminder = useCallback(
    async (enabled: boolean) => {
      try {
        await api.todoReminderSet(enabled);
        setTodoReminderState(enabled);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setSecretNotice = useCallback(
    async (enabled: boolean) => {
      try {
        setSecretNoticeState(await api.secretNoticeSet(enabled));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setSecretAsk = useCallback(
    async (enabled: boolean) => {
      // The switch waits while macOS asks.
      setSecretAskState(null);
      try {
        setSecretAskState(await api.secretAskSet(enabled));
        setError(null);
      } catch (failure) {
        setSecretAskState(!enabled);
        setError(toSecretAskError(failure));
      }
    },
    [api],
  );

  const setIslandAlerts = useCallback(
    async (enabled: boolean) => {
      try {
        await api.islandAlertsSet(enabled);
        setIslandAlertsState(enabled);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setIslandMascot = useCallback(
    async (mode: MascotMode) => {
      try {
        await api.islandMascotSet(mode);
        setIslandMascotState(mode);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  // "Show me": nothing to keep; a failure only means the notch did not hear it.
  const previewMascot = useCallback(async () => {
    await api.islandMascotPreview().catch(() => {});
  }, [api]);

  const setIslandStatus = useCallback(
    async (enabled: boolean) => {
      try {
        await api.islandStatusSet(enabled);
        setIslandStatusState(enabled);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setNotchBackground = useCallback(
    async (background: NotchBackground) => {
      try {
        await api.notchBackgroundSet(background);
        setNotchBackgroundState(background);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setNotchStyle = useCallback(
    async (style: NotchStyle) => {
      try {
        await api.notchStyleSet(style);
        setNotchStyleState(style);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setNotchHover = useCallback(
    async (hover: NotchHover) => {
      try {
        // Rust keeps the waits inside its limits; show what it saved.
        setNotchHoverState(await api.notchHoverSet(hover));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setNotchSwipe = useCallback(
    async (enabled: boolean) => {
      try {
        await api.notchSwipeSet(enabled);
        setNotchSwipeState(enabled);
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
      }
    },
    [api],
  );

  const setIslandModules = useCallback(
    async (modules: IslandModules) => {
      try {
        setIslandModulesState(await api.islandModulesSet(modules));
        setError(null);
      } catch (failure) {
        setError(toSettingsError(failure));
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
    captureShortcut,
    captureShortcutActive,
    newNoteShortcut,
    newNoteShortcutActive,
    findingShortcut,
    findingShortcutActive,
    autoCopy,
    todoReminder,
    secretNotice,
    secretAsk,
    islandAlerts,
    islandStatus,
    islandMascot,
    previewMascot,
    notchHover,
    notchBackground,
    notchStyle,
    notchSwipe,
    islandModules,
    login,
    panelMode,
    error,
    setShortcut,
    setCaptureShortcut,
    setNewNoteShortcut,
    setFindingShortcut,
    setAutoCopy,
    setTodoReminder,
    setSecretNotice,
    setSecretAsk,
    setIslandAlerts,
    setIslandStatus,
    setIslandMascot,
    setNotchHover,
    setNotchBackground,
    setNotchStyle,
    setNotchSwipe,
    setIslandModules,
    setLaunchAtLogin,
    setPanelMode,
    clearError: useCallback(() => setError(null), []),
  };
}
