import { useCallback, useEffect, useState } from 'react';
import type { UpdaterApi, UpdaterState } from '@/lib/ipc/updater';

export interface Updater {
  /** Null until read once, or when it cannot be read. */
  state: UpdaterState | null;
  reload: () => Promise<void>;
  /** Downloads, installs and restarts. A failure shows in `state.phase`. */
  install: () => void;
  skip: (version: string) => void;
  /** "What's new" has been seen. */
  seen: () => void;
  /** The answer to "check once a day?". */
  turnOnDaily: () => void;
}

/** The updater as Rust sees it (D-141), read again whenever Rust says it changed. */
export function useUpdater(api: UpdaterApi): Updater {
  const [state, setState] = useState<UpdaterState | null>(null);

  const reload = useCallback(
    () =>
      api
        .state()
        .then(setState)
        .catch(() => {}),
    [api],
  );

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | undefined;
    void api
      .onChanged(() => void reload())
      .then((unlisten) => {
        if (gone) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    void reload();
    return () => {
      gone = true;
      stop?.();
    };
  }, [api, reload]);

  const install = useCallback(() => {
    void api
      .install()
      .then(() => api.restart())
      // Rust holds the outcome, so there is nothing more to keep here.
      .catch(() => {})
      .finally(() => void reload());
  }, [api, reload]);
  const skip = useCallback(
    (version: string) =>
      void api
        .skip(version)
        .catch(() => {})
        .finally(() => void reload()),
    [api, reload],
  );
  const seen = useCallback(
    () =>
      void api
        .seen()
        .catch(() => {})
        .finally(() => void reload()),
    [api, reload],
  );
  const turnOnDaily = useCallback(
    () =>
      void api
        .set({ auto: true })
        .then(setState)
        .catch(() => {}),
    [api],
  );

  return { state, reload, install, skip, seen, turnOnDaily };
}
