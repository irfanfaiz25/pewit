import { useRef, useState, type KeyboardEvent } from 'react';

/**
 * One Tab stop for a row of buttons, the arrow keys (and Home, End) between them: the ARIA toolbar
 * pattern. `props(index)` goes on each button.
 */
export function useRovingFocus(count: number) {
  const [current, setCurrent] = useState(0);
  const buttons = useRef<(HTMLElement | null)[]>([]);
  const active = Math.min(current, Math.max(count - 1, 0));

  const onKeyDown = (event: KeyboardEvent) => {
    const last = count - 1;
    const next =
      event.key === 'ArrowRight'
        ? active === last
          ? 0
          : active + 1
        : event.key === 'ArrowLeft'
          ? active === 0
            ? last
            : active - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null || count === 0) return;
    event.preventDefault();
    setCurrent(next);
    buttons.current[next]?.focus();
  };

  const props = (index: number) => ({
    ref: (node: HTMLElement | null) => {
      buttons.current[index] = node;
    },
    tabIndex: index === active ? 0 : -1,
    onFocus: () => setCurrent(index),
  });

  const focusFirst = () => {
    setCurrent(0);
    buttons.current[0]?.focus();
  };

  return { onKeyDown, props, focusFirst, select: setCurrent };
}
