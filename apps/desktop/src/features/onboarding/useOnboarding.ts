import { useCallback, useEffect, useState } from 'react';
import type { OnboardingApi } from '@/lib/ipc/onboarding';

export interface Onboarding {
  /** Null until known. When the answer cannot be read the setup is not shown. */
  done: boolean | null;
  /** Marks it done (also when it was skipped); resolves true when that was saved. */
  finish: () => Promise<boolean>;
  restart: () => Promise<void>;
}

/** Whether the first-run setup has to be shown. */
export function useOnboarding(api: OnboardingApi): Onboarding {
  const [done, setDone] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    api
      .isDone()
      .then((value) => {
        if (active) setDone(value !== false);
      })
      // A setup that cannot be looked up must never stand in front of Settings.
      .catch(() => {
        if (active) setDone(true);
      });
    return () => {
      active = false;
    };
  }, [api]);

  const finish = useCallback(async () => {
    try {
      await api.finish();
      return true;
    } catch {
      return false;
    }
  }, [api]);

  const restart = useCallback(() => api.restart().catch(() => {}), [api]);

  return { done, finish, restart };
}
