import { useEffect, useRef } from 'react';

interface MoreRowsProps {
  /** Rows not mounted yet. */
  count: number;
  onMore: () => void;
  label: string;
}

/**
 * The end of a long list (10J): it mounts the next page by itself as it scrolls near, and is a
 * button too, so the keyboard and VoiceOver reach the rest without scrolling.
 */
export function MoreRows({ count, onMore, label }: MoreRowsProps) {
  const button = useRef<HTMLButtonElement>(null);
  const onMoreRef = useRef(onMore);
  useEffect(() => {
    onMoreRef.current = onMore;
  }, [onMore]);

  useEffect(() => {
    const target = button.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    // The list this button ends; the next page is mounted when it comes within 400 px of view.
    const root = target.closest('ul');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMoreRef.current();
      },
      { root, rootMargin: '0px 0px 400px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
    // A new count means a new page was mounted: look again from the new end.
  }, [count]);

  return (
    <button
      ref={button}
      type="button"
      onClick={onMore}
      className="text-ink-2 hover:text-ink w-full rounded-lg py-2 text-center text-[13px]"
    >
      {label}
    </button>
  );
}
