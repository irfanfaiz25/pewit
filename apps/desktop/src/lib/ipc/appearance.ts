import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { MarkdownMarks } from '@/lib/editorPrefs';
import type { ThemePreference } from '@/lib/theme';

export type LanguagePreference = 'auto' | 'en' | 'id';
export const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ['auto', 'en', 'id'];

/** Mirrors `Appearance` in `src-tauri/src/native/appearance.rs`. */
export interface Appearance {
  theme: ThemePreference;
  language: LanguagePreference;
  /** Missing from an older app: treated as `editing`. */
  markdownMarks: MarkdownMarks;
}

export interface AppearanceApi {
  get(): Promise<Appearance>;
  /** Saves it and tells every window; resolves to what was saved. */
  set(appearance: Appearance): Promise<Appearance>;
  /** Called when any window changes it. Returns an unsubscribe function. */
  onChanged(callback: (appearance: Appearance) => void): Promise<() => void>;
}

export const tauriAppearanceApi: AppearanceApi = {
  get: () => invoke<Appearance>('appearance_get'),
  set: (appearance) => invoke<Appearance>('appearance_set', { appearance }),
  onChanged: (callback) =>
    listen<Appearance>('appearance://changed', (event) => callback(event.payload)),
};
