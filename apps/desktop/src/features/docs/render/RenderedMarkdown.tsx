import { useEffect, useMemo, useRef } from 'react';
import { ANCHOR_PREFIX } from './markdownIt';
import { renderMarkdown } from './renderMarkdown';

/**
 * Scrolls to the heading a link like `#how-to-read` names, inside `root`. Returns false when there
 * is no such heading (the click then does nothing).
 */
export function goToAnchor(root: HTMLElement, anchor: string): boolean {
  let name = anchor.replace(/^#/, '');
  try {
    name = decodeURIComponent(name);
  } catch {
    // A broken escape is taken as it is.
  }
  const wanted = [`${ANCHOR_PREFIX}${name}`, `${ANCHOR_PREFIX}${name.toLowerCase()}`];
  const target = [...root.querySelectorAll<HTMLElement>('[id]')].find((element) =>
    wanted.includes(element.id),
  );
  if (!target) return false;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  target.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  // A keyboard or VoiceOver user lands on the heading, not only the eye.
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
}

/**
 * A rendered markdown document. The one place in the app where HTML is put on a page, and it only
 * ever gets what `renderMarkdown` returns, which has been through the sanitizer. Links to a heading
 * of the same doc scroll to it.
 */
export function RenderedMarkdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const root = useRef<HTMLElement>(null);

  // A listener, not a prop: the article itself is not interactive, its links are.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]');
      if (!link || !element.contains(link)) return;
      event.preventDefault();
      goToAnchor(element, link.getAttribute('href') ?? '');
    };
    element.addEventListener('click', onClick);
    return () => element.removeEventListener('click', onClick);
  }, []);

  // Safe: `html` was cleaned by renderMarkdown (see sanitize.ts); there is no other source.
  return <article ref={root} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
