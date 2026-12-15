import { useCallback, useEffect, useRef, useState } from 'react';
import { toExportError, type ExportApi, type ExportErrorCode } from '@/lib/ipc/export';
import { renderMarkdown } from '../render/renderMarkdown';

/** How long the "copied" or "saved" note stays. */
export const NOTE_MS = 3000;

/** What the last action did, as a translation key plus its values; shown to the user for a moment. */
export type ExportNote =
  | { kind: 'ok'; key: 'copiedMarkdown' | 'copiedRichText' | 'saved' | 'savedPdf'; name?: string }
  | { kind: 'error'; key: ExportErrorCode | 'copyFailed' | 'linkFailed' };

export interface DocExport {
  note: ExportNote | null;
  saveMarkdown: () => Promise<void>;
  copyMarkdown: () => Promise<void>;
  copyRichText: () => Promise<void>;
  /** Opens a web address from a link in the text; says so when it cannot be opened. */
  openLink: (url: string) => Promise<void>;
  /** Saves what is on screen to the file first, then opens the reading view. */
  openReader: () => Promise<void>;
  /** Opens the macOS print panel (which also has Save as PDF). */
  print: () => Promise<void>;
  /** Asks where to save, then saves a PDF of the page without any print panel. */
  exportPdf: () => Promise<void>;
}

interface DocExportSource {
  docId: string;
  /** The file name to suggest, for example `plan.md`. */
  fileName: string;
  /** The text as it is now (the editor's, even when it is not saved yet). */
  getText: () => string;
  /** Makes sure the file has what is on screen; resolves when it does (or cannot). */
  flush?: () => Promise<void>;
}

const baseName = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** The ways to take a doc out of Pewit: a `.md` copy, Markdown or rich text on the clipboard, a PDF. */
export function useDocExport(api: ExportApi, source: DocExportSource): DocExport {
  const [note, setNote] = useState<ExportNote | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = useCallback((next: ExportNote) => {
    setNote(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), NOTE_MS);
  }, []);

  const saveMarkdown = useCallback(async () => {
    try {
      const path = await api.saveMarkdown(source.fileName, source.getText());
      if (path) say({ kind: 'ok', key: 'saved', name: baseName(path) });
    } catch (failure) {
      say({ kind: 'error', key: toExportError(failure) });
    }
  }, [api, say, source]);

  const copyMarkdown = useCallback(async () => {
    try {
      const ok = await api.copyText(source.getText());
      say(ok ? { kind: 'ok', key: 'copiedMarkdown' } : { kind: 'error', key: 'copyFailed' });
    } catch {
      say({ kind: 'error', key: 'copyFailed' });
    }
  }, [api, say, source]);

  const copyRichText = useCallback(async () => {
    try {
      const text = source.getText();
      // Anchors lead nowhere once the text is pasted somewhere else, so they are left out.
      const ok = await api.copyRichText(renderMarkdown(text, { anchors: false }), text);
      say(ok ? { kind: 'ok', key: 'copiedRichText' } : { kind: 'error', key: 'copyFailed' });
    } catch {
      say({ kind: 'error', key: 'copyFailed' });
    }
  }, [api, say, source]);

  const openReader = useCallback(async () => {
    try {
      await source.flush?.();
      await api.openReader(source.docId);
    } catch (failure) {
      say({ kind: 'error', key: toExportError(failure) });
    }
  }, [api, say, source]);

  const print = useCallback(async () => {
    try {
      await api.print();
    } catch (failure) {
      say({ kind: 'error', key: toExportError(failure) });
    }
  }, [api, say]);

  const exportPdf = useCallback(async () => {
    try {
      const path = await api.exportPdf(source.fileName);
      if (path) say({ kind: 'ok', key: 'savedPdf', name: baseName(path) });
    } catch (failure) {
      say({ kind: 'error', key: toExportError(failure) });
    }
  }, [api, say, source]);

  const openLink = useCallback(
    async (url: string) => {
      try {
        await api.openLink(url);
      } catch {
        say({ kind: 'error', key: 'linkFailed' });
      }
    },
    [api, say],
  );

  return { note, saveMarkdown, copyMarkdown, copyRichText, openLink, openReader, print, exportPdf };
}
