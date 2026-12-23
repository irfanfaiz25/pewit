import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { Lapwing } from '@/features/mascot/Lapwing';
import type { IslandKind, IslandMessage } from '@/lib/ipc/island';

/** How each kind is drawn: its colour, its icon and the one motion the icon makes (D-140). */
export const LOOK: Record<IslandKind, { tone: string; icon: IconName; motion: string }> = {
  copied: { tone: 'done', icon: 'check', motion: 'stamp' },
  reminder: { tone: 'clay', icon: 'bell', motion: 'swing' },
  checkin: { tone: 'sage', icon: 'message', motion: 'hop' },
  update: { tone: 'sky', icon: 'download', motion: 'drop' },
  update_ask: { tone: 'sky', icon: 'repeat', motion: 'bloom' },
  agent: { tone: 'amber', icon: 'edit', motion: 'write' },
  agent_started: { tone: 'clay', icon: 'bot', motion: 'bloom' },
  agent_finished: { tone: 'done', icon: 'check', motion: 'stamp' },
  timer: { tone: 'clay', icon: 'timer', motion: 'swing' },
  track: { tone: 'clay', icon: 'music', motion: 'bloom' },
};

/** The moments worth the bird and a little burst; everything else is an icon. */
const CELEBRATED: ReadonlySet<IslandKind> = new Set(['agent_finished', 'timer']);

/** Where each piece of the burst flies (px). */
const BITS = [
  [-22, -20],
  [-8, -26],
  [10, -24],
  [22, -14],
  [-26, -2],
  [26, 2],
];

/**
 * The picture beside an island message: the lapwing with a burst when the agents finished or a
 * timer ran out, the agent's own mark when one started, else an icon that moves once the way its
 * meaning suggests. Nothing loops (D-135), and Reduce Motion draws it still. Decorative.
 */
export function IslandArt({ message, still }: { message: IslandMessage; still: boolean }) {
  const look = LOOK[message.kind];
  if (CELEBRATED.has(message.kind)) {
    return (
      <span aria-hidden="true" className="relative flex shrink-0">
        <Lapwing
          mood="done"
          moment={still ? null : 'hop'}
          loop={null}
          sweat={false}
          still={still}
          size={36}
        />
        {!still &&
          BITS.map(([x, y], index) => (
            <i
              key={index}
              className="mascot-bit toast-bit"
              style={{ '--bit-x': `${x}px`, '--bit-y': `${y}px` } as CSSProperties}
            />
          ))}
      </span>
    );
  }
  const started = message.kind === 'agent_started';
  return (
    <span
      aria-hidden="true"
      className="toast-orb"
      data-tone={look.tone}
      data-mark={started || undefined}
      data-still={still || undefined}
    >
      {!still && <span className="toast-ring" />}
      <span className="toast-glyph" data-motion={look.motion}>
        {started ? (
          <AgentLogo agent={message.agent} size={17} />
        ) : (
          <Icon name={look.icon} className="h-4 w-4" />
        )}
      </span>
    </span>
  );
}
