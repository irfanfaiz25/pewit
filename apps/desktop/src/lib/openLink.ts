import { invoke } from '@tauri-apps/api/core';
import { webUrl } from './linkify';

/**
 * Opens a web address in the default browser. Only http(s) addresses leave this function, and the
 * native side (`open_link`) checks the scheme again before handing it to macOS.
 */
export async function openWebLink(text: string): Promise<boolean> {
  const url = webUrl(text);
  if (!url) return false;
  try {
    await invoke('open_link', { link: url });
    return true;
  } catch {
    // The address was refused or no browser answered; nothing in the panel depends on it.
    return false;
  }
}
