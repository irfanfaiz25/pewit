import { useCallback, useState } from 'react';
import { toUiError, type DataApi, type Space, type SpaceColor, type UiError } from '@/lib/ipc/data';

export interface SpaceActions {
  error: UiError | null;
  clearError: () => void;
  /** Creates a Space; resolves to it, or null when it was refused. */
  create: (name: string) => Promise<Space | null>;
  rename: (space: Space, name: string) => Promise<boolean>;
  recolor: (space: Space, color: SpaceColor) => Promise<boolean>;
  /** Moves a Space one place up or down among `ordered` (the Spaces in use). */
  move: (space: Space, direction: -1 | 1, ordered: Space[]) => Promise<boolean>;
  setArchived: (space: Space, archived: boolean) => Promise<boolean>;
}

/** The changes a user can make to Spaces. Failures are kept as `error` for the menu to show. */
export function useSpaceActions(api: DataApi): SpaceActions {
  const [error, setError] = useState<UiError | null>(null);

  const attempt = useCallback(async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      const result = await work();
      setError(null);
      return result;
    } catch (failure) {
      setError(toUiError(failure));
      return null;
    }
  }, []);

  return {
    error,
    clearError: useCallback(() => setError(null), []),
    create: useCallback((name) => attempt(() => api.spacesCreate({ name })), [api, attempt]),
    rename: useCallback(
      async (space, name) =>
        name === space.name || (await attempt(() => api.spacesUpdate(space.id, { name }))) !== null,
      [api, attempt],
    ),
    recolor: useCallback(
      async (space, color) =>
        color === space.color ||
        (await attempt(() => api.spacesUpdate(space.id, { color }))) !== null,
      [api, attempt],
    ),
    move: useCallback(
      async (space, direction, ordered) => {
        const index = ordered.findIndex((item) => item.id === space.id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= ordered.length) return false;
        // "After" the Space before the new place; nothing before it means first.
        const after = direction === -1 ? ordered[target - 1]?.id : ordered[target]?.id;
        return (await attempt(() => api.spacesMove(space.id, after))) !== null;
      },
      [api, attempt],
    ),
    setArchived: useCallback(
      async (space, archived) =>
        (await attempt(() => api.spacesSetArchived(space.id, archived))) !== null,
      [api, attempt],
    ),
  };
}
