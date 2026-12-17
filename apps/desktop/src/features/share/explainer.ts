const KEY = 'pewit.share.explained';

/** Whether the person has already read the explainer of what sharing does (shown once, before the first link). */
export function hasSeenExplainer(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    // Storage may be unavailable; the explainer then shows each time, which is the safe side.
    return false;
  }
}

export function markExplainerSeen(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // Nothing to do: it will be shown again next time.
  }
}
