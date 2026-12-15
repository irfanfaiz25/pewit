import { useCallback, useEffect, useState } from 'react';
import {
  toDocsFolderError,
  type DocsFolderApi,
  type DocsFolderErrorCode,
  type DocsFolderState,
  type MovePlan,
} from '@/lib/ipc/docsFolder';

export interface DocsFolder {
  state: DocsFolderState | null;
  busy: boolean;
  error: DocsFolderErrorCode | null;
  /** What moving to the chosen folder would do, waiting for a yes. */
  plan: MovePlan | null;
  choose: () => Promise<void>;
  confirm: () => Promise<void>;
  cancel: () => void;
  useDefault: () => Promise<void>;
  restart: () => Promise<void>;
}

/** Where the docs are, and moving them: look first, then copy, then use it from the next start. */
export function useDocsFolder(api: DocsFolderApi): DocsFolder {
  const [state, setState] = useState<DocsFolderState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DocsFolderErrorCode | null>(null);
  const [plan, setPlan] = useState<MovePlan | null>(null);

  useEffect(() => {
    let active = true;
    api
      .state()
      .then((next) => {
        if (active) setState(next);
      })
      .catch((failure: unknown) => {
        if (active) setError(toDocsFolderError(failure));
      });
    return () => {
      active = false;
    };
  }, [api]);

  const step = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(toDocsFolderError(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  const choose = useCallback(
    () =>
      step(async () => {
        const next = await api.preview();
        // Cancelled: keep what was shown.
        if (next) setPlan(next);
      }),
    [api, step],
  );

  const confirm = useCallback(
    () =>
      step(async () => {
        setState(await api.apply());
        setPlan(null);
      }),
    [api, step],
  );

  const cancel = useCallback(() => {
    setPlan(null);
    void api.cancel();
  }, [api]);

  const useDefault = useCallback(
    () =>
      step(async () => {
        setPlan(null);
        setState(await api.reset());
      }),
    [api, step],
  );

  const restart = useCallback(() => step(() => api.restart()), [api, step]);

  return { state, busy, error, plan, choose, confirm, cancel, useDefault, restart };
}
