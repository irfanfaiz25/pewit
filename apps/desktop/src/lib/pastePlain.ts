import { invoke } from '@tauri-apps/api/core';

/**
 * Asks macOS to paste as plain text into what has the focus. A web view has no key for it, and the page may not read the clipboard
 * by itself; this way the text comes in as an ordinary paste. Outside the app (tests) nothing happens.
 */
export const askPlainPaste = (): void => {
  void invoke('paste_plain').catch(() => undefined);
};
