import { useCallback, useState } from 'react';
import {
  toArchiveError,
  type ArchiveApi,
  type ArchiveErrorCode,
  type ExportResult,
  type ImportSummary,
} from '@/lib/ipc/archive';

export interface Archive {
  busy: boolean;
  error: ArchiveErrorCode | null;
  /** What the last export wrote. */
  exported: ExportResult | null;
  /** What importing the chosen folder would do, waiting for a yes. */
  preview: ImportSummary | null;
  /** What the last import did. */
  imported: ImportSummary | null;
  /** With a password, secret text comes along, sealed with it. */
  exportAll: (password: string | null) => Promise<void>;
  chooseImport: () => Promise<void>;
  confirmImport: (password: string | null) => Promise<void>;
  cancelImport: () => void;
}

/** Export everything, and import it back in two steps: look, then do. */
export function useArchive(api: ArchiveApi): Archive {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ArchiveErrorCode | null>(null);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [imported, setImported] = useState<ImportSummary | null>(null);

  /** Runs one step; a failure is shown, and the busy flag always goes off. */
  const step = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(toArchiveError(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  const exportAll = useCallback(
    (password: string | null) =>
      step(async () => {
        setImported(null);
        setPreview(null);
        const result = await api.exportAll(password);
        // Cancelled: keep what was shown.
        if (result) setExported(result);
      }),
    [api, step],
  );

  const chooseImport = useCallback(
    () =>
      step(async () => {
        setExported(null);
        setImported(null);
        const summary = await api.importPreview();
        if (summary) setPreview(summary);
      }),
    [api, step],
  );

  const confirmImport = useCallback(
    (password: string | null) =>
      step(async () => {
        const summary = await api.importApply(password);
        setPreview(null);
        setImported(summary);
      }),
    [api, step],
  );

  const cancelImport = useCallback(() => {
    setPreview(null);
    void api.importCancel();
  }, [api]);

  return {
    busy,
    error,
    exported,
    preview,
    imported,
    exportAll,
    chooseImport,
    confirmImport,
    cancelImport,
  };
}
