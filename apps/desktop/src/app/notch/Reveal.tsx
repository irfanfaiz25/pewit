import type { CSSProperties, ReactNode } from 'react';
import { revealDelayMs, revealStyle } from '@/lib/motion';

interface RevealProps {
  show: boolean;
  /** Position in the stagger; later items appear a little after earlier ones. */
  index?: number;
  from?: 'below' | 'left' | 'right';
  children: ReactNode;
  className?: string;
}

/**
 * Content that comes into focus: it fades in, loses a little blur and slides into place, with a
 * small stagger. Items on the left flank slide out from the center (the notch), items on the right
 * flank do the same from the other side, so everything seems to grow out of the notch. Leaving is
 * quick so old content never lingers over the new shape. Transform, opacity and a small blur only.
 */
export function Reveal({ show, index = 0, from = 'below', children, className }: RevealProps) {
  const hidden: CSSProperties['transform'] =
    from === 'below'
      ? 'translateY(8px)'
      : from === 'left'
        ? 'translateX(14px)'
        : 'translateX(-14px)';
  return (
    <div
      className={className}
      style={revealStyle(show, { transform: hidden }, revealDelayMs(index))}
    >
      {children}
    </div>
  );
}

/** Animates a part of the sheet in while the sheet is open (see `Reveal`). */
export const revealWhen = (show: boolean) => (index: number, node: ReactNode) => (
  <Reveal show={show} index={index}>
    {node}
  </Reveal>
);
