import { useEffect, useMemo, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/motion';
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
  target.scrollIntoView?.({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
  // A keyboard or VoiceOver user lands on the heading, not only the eye.
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
}

interface RenderedMarkdownProps {
  text: string;
  className?: string;
  /**
   * Makes the task boxes tickable (13F): called with the place of the box among all the boxes of the page, in
   * order. The box itself does not change; the text does, and the page follows it. A box inside a quote stays
   * read-only. Without it every box is read-only, as the sanitizer leaves it.
   */
  onToggleTask?: (index: number) => void;
}

/**
 * A rendered markdown document. The one place in the app where HTML is put on a page, and it only
 * ever gets what `renderMarkdown` returns, which has been through the sanitizer. Links to a heading
 * of the same doc scroll to it.
 */
export function RenderedMarkdown({ text, className, onToggleTask }: RenderedMarkdownProps) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const root = useRef<HTMLElement>(null);
  const toggle = useRef(onToggleTask);
  useEffect(() => {
    toggle.current = onToggleTask;
  }, [onToggleTask]);
  const tickable = onToggleTask !== undefined;

  // After each render of the page: the boxes outside quotes become real, focusable checkboxes.
  useEffect(() => {
    const element = root.current;
    if (!element || !tickable) return;
    for (const box of element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      if (box.closest('blockquote') !== null) continue;
      box.disabled = false;
      // Named by its task, as the editor's boxes are.
      box.setAttribute('aria-label', box.closest('li')?.textContent?.trim() ?? '');
    }
  }, [html, tickable]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onBoxClick = (event: MouseEvent) => {
      const box = (event.target as Element | null)?.closest?.('input[type="checkbox"]');
      if (!(box instanceof HTMLInputElement) || box.disabled || !toggle.current) return;
      // The text decides what the box shows: it changes when the edit is saved and the page renders again.
      event.preventDefault();
      const boxes = [...element.querySelectorAll('input[type="checkbox"]')];
      toggle.current(boxes.indexOf(box));
    };
    element.addEventListener('click', onBoxClick);
    return () => element.removeEventListener('click', onBoxClick);
  }, []);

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
