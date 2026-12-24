import { useEffect, useState } from 'react';
import {
  DEFAULT_MODULES,
  type IslandModules,
  type IslandModulesApi,
} from '@/lib/ipc/islandModules';

const wellFormed = (value: unknown): value is IslandModules =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as IslandModules).order) &&
  Array.isArray((value as IslandModules).hidden);

/**
 * The panel's tabs (D-116): read once, then kept in step with Settings. Every tab shows, in the
 * built-in order, until the stored choice says otherwise, also when it cannot be read.
 */
export function useIslandModules(api: IslandModulesApi): IslandModules {
  const [modules, setModules] = useState<IslandModules>(DEFAULT_MODULES);
  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    void api
      .get()
      .then((value) => {
        if (!gone && wellFormed(value)) setModules(value);
      })
      .catch(() => {});
    void api
      .onChanged((value) => {
        if (wellFormed(value)) setModules(value);
      })
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      });
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);
  return modules;
}
