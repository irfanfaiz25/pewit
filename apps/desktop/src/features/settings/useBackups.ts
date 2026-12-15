import { useCallback, useEffect, useState } from 'react';
import {
  toBackupError,
  type BackupErrorCode,
  type BackupInfo,
  type BackupsApi,
} from '@/lib/ipc/backups';

export interface Backups {
  /** Newest first; null until known. */
  backups: BackupInfo[] | null;
  busy: boolean;
  /** The restore was accepted; Pewit restarts in a moment. */
  restarting: boolean;
  error: BackupErrorCode | null;
  backUpNow: () => Promise<void>;
  restore: (backup: BackupInfo) => Promise<void>;
}

/** The backups that can be restored, and the two things to do with them. */
export function useBackups(api: BackupsApi): Backups {
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<BackupErrorCode | null>(null);

  const load = useCallback(async () => {
    try {
      setBackups(await api.list());
    } catch (failure) {
      setError(toBackupError(failure));
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const backUpNow = useCallback(async () => {
    setBusy(true);
    try {
      await api.create();
      setError(null);
    } catch (failure) {
      setError(toBackupError(failure));
    } finally {
      setBusy(false);
      await load();
    }
  }, [api, load]);

  const restore = useCallback(
    async (backup: BackupInfo) => {
      setBusy(true);
      try {
        await api.restore(backup.id);
        setError(null);
        setRestarting(true);
      } catch (failure) {
        setError(toBackupError(failure));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  return { backups, busy, restarting, error, backUpNow, restore };
}
