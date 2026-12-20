import { useCallback, useEffect, useState } from 'react';
import type { UsageApi, UsageSource } from '@/lib/ipc/usage';

export interface Sources {
  list: UsageSource[];
  busy: boolean;
  /** The last change was refused (a bad name or folder) or could not be saved. */
  failed: boolean;
  /** "Add APX profiles" found nothing new. */
  noneFound: boolean;
  add: () => Promise<void>;
  addProfiles: () => Promise<void>;
  rename: (index: number, label: string) => Promise<void>;
  remove: (index: number) => Promise<void>;
}

/** A name for a folder the person picked: its last component, cut to fit and made different from the others. */
export function labelFor(path: string, taken: string[]): string {
  const name = path.replace(/\/+$/, '').split('/').pop() || 'Logs';
  const base = name.replace(/^\./, '').slice(0, 20) || 'Logs';
  const used = (value: string) => taken.some((t) => t.toLowerCase() === value.toLowerCase());
  let label = base;
  for (let n = 2; used(label) || /^(claude|codex)$/i.test(label); n++) label = `${base} ${n}`;
  return label;
}

/**
 * The extra log folders of the agent usage reader (D-122): read while `active`, changed one step at a time. Every
 * change is saved at once (the list is short); the reader starts again on its own.
 */
export function useSources(api: UsageApi, active: boolean): Sources {
  const [list, setList] = useState<UsageSource[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [noneFound, setNoneFound] = useState(false);

  useEffect(() => {
    if (!active) return;
    let gone = false;
    api
      .sourcesGet()
      .then((next) => !gone && setList(next))
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [api, active]);

  const save = useCallback(
    async (next: UsageSource[]) => {
      setBusy(true);
      setNoneFound(false);
      try {
        setList(await api.sourcesSet(next));
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  const add = useCallback(async () => {
    try {
      const path = await api.sourcePick();
      if (path) {
        await save([
          ...list,
          {
            label: labelFor(
              path,
              list.map((s) => s.label),
            ),
            path,
          },
        ]);
      }
    } catch {
      setFailed(true);
    }
  }, [api, list, save]);

  const addProfiles = useCallback(async () => {
    try {
      const found = await api.sourcesDetect();
      if (found.length === 0) {
        setNoneFound(true);
        return;
      }
      await save([...list, ...found]);
    } catch {
      setFailed(true);
    }
  }, [api, list, save]);

  const rename = useCallback(
    async (index: number, label: string) => {
      if (list[index]?.label === label.trim()) return;
      await save(list.map((source, i) => (i === index ? { ...source, label } : source)));
    },
    [list, save],
  );

  const remove = useCallback(
    async (index: number) => save(list.filter((_, i) => i !== index)),
    [list, save],
  );

  return { list, busy, failed, noneFound, add, addProfiles, rename, remove };
}
