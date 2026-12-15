import { useMemo } from 'react';
import { renderMarkdown } from './renderMarkdown';

/**
 * A rendered markdown document. The one place in the app where HTML is put on a page, and it only
 * ever gets what `renderMarkdown` returns, which has been through the sanitizer.
 */
export function RenderedMarkdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  // Safe: `html` was cleaned by renderMarkdown (see sanitize.ts); there is no other source.
  return <article className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
