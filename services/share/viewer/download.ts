// "Download .md" (Phase 12D): the file is made here, in the browser, from the text that was just decrypted. Nothing
// is sent anywhere, and the file is the doc's markdown exactly as it was shared.

const MAX_NAME = 80;

/** A file name made of a title: no path characters, no control characters, never empty, ends in `.md` unless told. */
export function fileName(title: string, extension = 'md'): string {
  const base = title
    .normalize('NFC')
    // Characters a file name cannot hold on some system, and anything that is not meant to be seen.
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^[.\s]+/u, '')
    .slice(0, MAX_NAME)
    .trim()
    .replace(/\s/gu, '-');
  return `${base === '' ? 'document' : base}.${extension}`;
}

/** The file's content: the markdown as UTF-8, no byte-order mark, no change. */
export function markdownBlob(markdown: string): Blob {
  return new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
}

/** Saves `markdown` as a file named after `title`. */
export function downloadMarkdown(markdown: string, title: string): void {
  const url = URL.createObjectURL(markdownBlob(markdown));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(title);
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has started the download by now; the address is not needed any more.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
