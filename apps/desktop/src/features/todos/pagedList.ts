import { useCallback, useState } from 'react';

/**
 * How many rows a list mounts at first, and how many more each time the end comes near. A row is
 * about 0.1 MB in WebKit, so mounting 5,000 at once cost over a gigabyte per panel (10J); a page
 * is far more than a panel shows.
 */
export const LIST_PAGE = 50;

/** The number of rows to mount so that row `index` is among them (whole pages, never fewer). */
export function rowsFor(index: number, shown: number): number {
  if (index < shown) return shown;
  return Math.ceil((index + 1) / LIST_PAGE) * LIST_PAGE;
}

export interface PagedList {
  /** How many of the items to mount. */
  shown: number;
  /** Items past the mounted ones. */
  remaining: number;
  /** Mount the next page. */
  more: () => void;
  /** Mount enough rows to reach item `index` (for focus or a keyboard move past the end). */
  reach: (index: number) => void;
}

/**
 * A list that mounts its rows a page at a time, more as the person scrolls near its end. It starts
 * over at one page when `resetKey` changes (another Space, view or sort).
 */
export function usePagedList(total: number, resetKey: string): PagedList {
  const [state, setState] = useState({ key: resetKey, rows: LIST_PAGE });
  // A new list: back to one page (state reset while rendering, not in an effect).
  let rows = state.rows;
  if (state.key !== resetKey) {
    rows = LIST_PAGE;
    setState({ key: resetKey, rows });
  }
  const more = useCallback(
    () => setState((current) => ({ ...current, rows: current.rows + LIST_PAGE })),
    [],
  );
  const reach = useCallback(
    (index: number) => setState((current) => ({ ...current, rows: rowsFor(index, current.rows) })),
    [],
  );
  const shown = Math.min(total, rows);
  return { shown, remaining: total - shown, more, reach };
}
