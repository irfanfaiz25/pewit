import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { Lapwing } from '@/features/mascot/Lapwing';
import { PillAmbience } from '@/features/mascot/PillAmbience';
import { revealDelayMs, revealStyle } from '@/lib/motion';
import type { IslandMessage } from '@/lib/ipc/island';

interface ActivityToastProps {
  message: IslandMessage;
  /** The shape has grown; the words come in after it, and the bird starts to move. */
  shown: boolean;
  reducedMotion: boolean;
  /** A click: open the panel. */
  onOpen: () => void;
}

/**
 * The island's message for an agent that started or whose work is done (D-129): the lapwing acts it out (it perks up
 * and pecks, or hops) beside a speech bubble with the title and the project. A soft colour field sits behind (clouds
 * while it starts, one sheen when done) and a thin line under it shrinks over the time the message stays, so the
 * person sees when it will go; it holds while the pointer is on the island, like the message itself. The row keeps
 * 14 px free at the bottom for that line, so nothing is drawn over the bubble or the bird.
 */
export function ActivityToast({ message, shown, reducedMotion, onOpen }: ActivityToastProps) {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  const finished = message.kind === 'agent_finished';
  // The bird waits until the island is open, so its first motion is seen; Reduce Motion draws the pose only.
  const still = reducedMotion || !shown;
  return (
    <div
      className="motion-fade relative isolate flex h-full items-center gap-2.5 px-4 pb-3 text-[12px]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      style={revealStyle(
        shown,
        {
          transform: reducedMotion ? 'none' : 'translateY(-6px) scale(0.98)',
          filter: reducedMotion ? 'none' : 'blur(4px)',
        },
        revealDelayMs(),
      )}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <PillAmbience ambience={finished ? 'done' : 'work'} night={false} still={still} />
      </span>
      <Lapwing
        mood={finished ? 'done' : 'working'}
        moment={still ? null : finished ? 'hop' : 'perk'}
        loop={still || finished ? null : 'peck'}
        sweat={false}
        still={still}
        size={36}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        aria-label={t(`island.open.${message.kind}`, { title: message.title })}
        className="relative flex min-w-0 flex-1 cursor-default flex-col rounded-xl bg-white/[0.08] px-3 py-1.5 text-left"
      >
        <span
          aria-hidden="true"
          className="absolute top-1/2 -left-[5px] h-2.5 w-2.5 -translate-y-1/2 rotate-45 rounded-[2px] bg-white/[0.08]"
        />
        <span className="truncate text-[13px] font-semibold text-white/95">{message.title}</span>
        {message.detail && <span className="truncate text-white/60">{message.detail}</span>}
      </button>
      {finished && (
        <span
          aria-hidden="true"
          className="bg-success text-notch mascot-arrive flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
        >
          <Icon name="check" size="sm" className="h-3 w-3" />
        </span>
      )}
      {shown && !reducedMotion && (
        <span aria-hidden="true" className="island-count" data-tone={finished ? 'done' : 'start'}>
          <i
            style={
              {
                '--stay': `${message.stayMs}ms`,
                animationPlayState: held ? 'paused' : 'running',
              } as CSSProperties
            }
          />
        </span>
      )}
    </div>
  );
}
