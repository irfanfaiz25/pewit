import { useCallback, useEffect, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '@/lib/motion';
import { rangesOf } from './render/domFind';

const ALL = 'find';
const CURRENT = 'find-current';
/** How near (px) to an edge of the page a match still counts as seen. */
const EDGE = 24;

/** Marks the matches without touching the page. Safari before 17.2 cannot: there the page only goes to the match. */
function mark(ranges: readonly Range[], current: Range | undefined) {
  if (typeof Highlight === 'undefined' || !CSS.highlights) return;
  CSS.highlights.set(ALL, new Highlight(...ranges));
  CSS.highlights.set(CURRENT, new Highlight(...(current ? [current] : [])));
}

function unmark() {
  if (typeof Highlight === 'undefined' || !CSS.highlights) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

/** Brings a match to the middle of the page, unless it can be seen already. */
function reveal(scroller: HTMLElement, range: Range) {
  const match = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (match.top >= view.top + EDGE && match.bottom <= view.bottom - EDGE) return;
  scroller.scrollBy({
    top: match.top - view.top - (view.height - match.height) / 2,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
}

export interface ReaderFind {
  open: boolean;
  query: string;
  count: number;
  current: number | null;
  /** Goes up each time find is asked for, so the bar takes the focus again. */
  asked: number;
  show: () => void;
  close: () => void;
  look: (query: string) => void;
  step: (direction: 1 | -1) => void;
}

/** Find in the reading view (D-151): ⌘F, ⌘G and ⇧⌘G, over the page as it is rendered. `text` is what the page shows. */
export function useReaderFind(
  /** The element that scrolls and holds the text. */
  page: RefObject<HTMLElement | null>,
  text: string | null,
): ReaderFind {
  const [asked, setAsked] = useState(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [ranges, setRanges] = useState<Range[]>([]);

  const show = useCallback(() => {
    if (text === null) return;
    setOpen(true);
    setAsked((count) => count + 1);
  }, [text]);
  const close = useCallback(() => setOpen(false), []);
  const look = useCallback((next: string) => {
    setQuery(next);
    setAt(0);
  }, []);
  const step = useCallback(
    (direction: 1 | -1) => {
      if (ranges.length > 0) setAt((index) => (index + direction + ranges.length) % ranges.length);
    },
    [ranges.length],
  );

  // After the page is drawn: a tick (or a change from elsewhere) makes new nodes, so the places are read again.
  useEffect(() => {
    const root = page.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the places exist only once the page is drawn
    setRanges(open && root ? rangesOf(root, query) : []);
  }, [page, open, query, text]);

  const current = ranges[Math.min(at, ranges.length - 1)];
  useEffect(() => {
    if (!open) return;
    mark(ranges, current);
    if (current && page.current) reveal(page.current, current);
    return unmark;
  }, [page, open, ranges, current]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.metaKey || event.altKey || event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === 'f' && !event.shiftKey) {
        event.preventDefault();
        show();
      } else if (key === 'g') {
        event.preventDefault();
        if (open) step(event.shiftKey ? -1 : 1);
        else show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, show, step]);

  return {
    open,
    query,
    count: ranges.length,
    current: current ? ranges.indexOf(current) : null,
    asked,
    show,
    close,
    look,
    step,
  };
}
