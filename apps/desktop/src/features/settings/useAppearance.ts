import { useCallback, useEffect, useState } from 'react';
import i18n, { detectLanguage } from '@/lib/i18n';
import { setMarkdownMarks } from '@/lib/editorPrefs';
import type { Appearance, AppearanceApi } from '@/lib/ipc/appearance';
import { applyTheme } from '@/lib/theme';

/** Puts a look, a language and the editor's marks setting on this window. "Auto" follows the Mac. */
export function applyAppearance(appearance: Appearance): void {
  applyTheme(appearance.theme);
  setMarkdownMarks(appearance.markdownMarks);
  const language =
    appearance.language === 'auto'
      ? detectLanguage(typeof navigator === 'undefined' ? undefined : navigator.language)
      : appearance.language;
  if (i18n.language !== language) void i18n.changeLanguage(language);
}

/**
 * Keeps this window in step with the saved look and language: applies them at start and whenever
 * any window changes them. Every window uses it, so a change in Settings reaches the panels.
 */
export function useAppearanceSync(api: AppearanceApi): void {
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    api
      .get()
      .then((appearance) => {
        if (active) applyAppearance(appearance);
      })
      .catch(() => {
        // Without the saved look the window keeps the Mac's.
      });
    void api
      .onChanged((appearance) => {
        if (active) applyAppearance(appearance);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [api]);
}

export interface AppearanceSettings {
  /** Null until known. */
  appearance: Appearance | null;
  failed: boolean;
  change: (patch: Partial<Appearance>) => Promise<void>;
}

/** The look and language as the Settings window edits them. */
export function useAppearanceSettings(api: AppearanceApi): AppearanceSettings {
  const [appearance, setAppearance] = useState<Appearance | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get()
      .then((next) => {
        if (active) setAppearance(next);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [api]);

  const change = useCallback(
    async (patch: Partial<Appearance>) => {
      if (!appearance) return;
      const next = { ...appearance, ...patch };
      try {
        setAppearance(await api.set(next));
        setFailed(false);
      } catch {
        setFailed(true);
      }
    },
    [api, appearance],
  );

  return { appearance, failed, change };
}
