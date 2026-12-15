import { invoke } from '@tauri-apps/api/core';

export type PanelKind = 'notch' | 'sticky';

/**
 * Tells the native side that a panel has been painted after the global shortcut. Returns the
 * milliseconds since the shortcut was pressed, or null when the panel was not opened by it.
 */
export function reportVisible(kind: PanelKind): Promise<number | null> {
  return invoke<number | null>('perf_report_visible', { kind });
}
