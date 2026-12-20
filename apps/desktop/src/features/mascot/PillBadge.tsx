import type { CSSProperties } from 'react';
import { Icon } from '@/components/ui/Icon';
import type { Badge } from './mood';

/** Where each bit of the check's little burst flies (px), and its colour. */
const BITS: { x: number; y: number; color: string }[] = [
  { x: -12, y: -8, color: 'var(--accent-fill)' },
  { x: -6, y: -13, color: 'var(--mascot-belly)' },
  { x: 0, y: -9, color: 'var(--mascot-sheen)' },
  { x: 6, y: -13, color: 'var(--mascot-drop)' },
  { x: 12, y: -8, color: 'var(--accent-fill)' },
];

const ring = 'border-clay pointer-events-none absolute inset-0 rounded-full border-[1.5px]';

/**
 * The right side of the pill beside the lapwing (D-125, D-127): a count (pulsing while an agent waits for you), the
 * agent's mark with one ping when it starts, three dots while it works, a check with a little burst when it is done.
 * Each kind mounts anew (`key`), so its arrival plays once. Decorative: the notch button names the status.
 */
export function PillBadge({ badge }: { badge: Badge }) {
  if (!badge) return null;
  return (
    <span
      key={badge.kind}
      className="mascot-arrive relative flex h-5 min-w-5 items-center justify-center"
    >
      <BadgeContent badge={badge} />
    </span>
  );
}

function BadgeContent({ badge }: { badge: NonNullable<Badge> }) {
  switch (badge.kind) {
    case 'agent':
      return (
        <>
          <span className={`${ring} mascot-ping`} />
          <svg viewBox="0 0 16 16" width={14} height={14} aria-hidden="true" focusable="false">
            <path
              d="M8 1.5l1.2 4.1 4.3-1.2-3.1 3.1 3.1 3.1-4.3-1.2L8 13.5l-1.2-4.1-4.3 1.2 3.1-3.1-3.1-3.1 4.3 1.2z"
              fill="var(--accent-fill)"
            />
          </svg>
        </>
      );
    case 'working':
      return (
        <span className="flex gap-[2.5px]" data-testid="mascot-dots">
          {[0, 1, 2].map((dot) => (
            <i key={dot} className="mascot-dot bg-clay block h-1 w-1 rounded-full" />
          ))}
        </span>
      );
    case 'check':
      return (
        <>
          {BITS.map((bit, index) => (
            <i
              key={index}
              className="mascot-bit pointer-events-none absolute h-[3px] w-[3px] rounded-[1px] opacity-0"
              style={
                {
                  background: bit.color,
                  '--bit-x': `${bit.x}px`,
                  '--bit-y': `${bit.y}px`,
                } as CSSProperties
              }
            />
          ))}
          <span className="bg-clay text-on-clay flex h-5 w-5 items-center justify-center rounded-full">
            <Icon name="check" size="sm" className="h-3 w-3" />
          </span>
        </>
      );
    case 'count':
      return (
        <>
          {badge.alert && <span className={`${ring} mascot-alert`} />}
          <span className="bg-clay text-on-clay block min-w-5 rounded-full px-1.5 text-center font-mono text-[11px] leading-5 font-semibold">
            {badge.value > 9 ? '9+' : badge.value}
          </span>
        </>
      );
  }
}
