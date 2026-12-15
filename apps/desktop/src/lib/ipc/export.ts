import { invoke } from '@tauri-apps/api/core';

/** The codes of `ExportError` in `src-tauri/src/native/export.rs`; anything else is `failed`. */
export type ExportErrorCode = 'too_large' | 'write_failed' | 'failed';

export function toExportError(error: unknown): ExportErrorCode {
  return error === 'too_large' || error === 'write_failed' ? error : 'failed';
}

/** Getting a doc out of Pewit. Nothing here changes the doc. */
export interface ExportApi {
  /** Asks where to save, then writes a `.md` copy. Resolves to the path, or null if cancelled. */
  saveMarkdown(suggestedName: string, content: string): Promise<string | null>;
  /** Puts formatted text (HTML plus plain text) on the clipboard. */
  copyRichText(html: string, text: string): Promise<boolean>;
  copyText(text: string): Promise<boolean>;
  /** Opens a web address in the default browser (http and https only; the native side checks). */
  openLink(url: string): Promise<void>;
  /** Opens the reading view of a doc (from which it can be printed or saved as PDF). */
  openReader(id: string): Promise<void>;
  /** Opens the print panel of the reading view window this is called from. */
  print(): Promise<void>;
  /** Asks where to save, then saves the reading view as a PDF. Resolves to the path, or null if cancelled. */
  exportPdf(suggestedName: string): Promise<string | null>;
}

export const tauriExportApi: ExportApi = {
  saveMarkdown: (suggested, content) =>
    invoke<string | null>('export_markdown', { suggested, content }),
  copyRichText: (html, text) => invoke<boolean>('copy_rich_text', { html, text }),
  copyText: (text) => invoke<boolean>('copy_text', { value: text }),
  openLink: async (url) => {
    await invoke('open_link', { link: url });
  },
  openReader: async (id) => {
    await invoke('reader_open', { id });
  },
  print: async () => {
    await invoke('reader_print');
  },
  exportPdf: (suggested) => invoke<string | null>('export_pdf', { suggested }),
};
