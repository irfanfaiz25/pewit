import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { Lapwing } from '@/features/mascot/Lapwing';
import { PillAmbience } from '@/features/mascot/PillAmbience';
import { nightField } from '@/features/mascot/ambience';
import { poseOf } from './homeLead';
import type { NowRow } from '@/lib/ipc/now';

interface HomeHeroProps {
  row: NowRow;
  /** The row's second line ("Claude is working"). */
  detail: string;
  /** The lapwing acts the state out; without it (the setting is Off) a plain mark stands in. */
  bird: boolean;
  /** Nothing moves: Reduce Motion, or the panel is closed. */
  still: boolean;
  /** How long it has worked, already formatted; nothing when the start is not known. */
  elapsed?: string | null;
  /** The row's one action, if it has one (a request's Review). */
  action?: ReactNode;
}

/**
 * The agent banner at the top of Home (D-129): the lapwing in an outlined circle, so nothing covers it, acts out what
 * the lead agent does (pecks while it works, nods while it waits, hops once when it is done) over a soft colour field
 * and a thin line that runs along the bottom while it works. The words are the project and the existing second line.
 */
export function HomeHero({ row, detail, bird, still, elapsed, action }: HomeHeroProps) {
  const { t } = useTranslation();
  const pose = poseOf(row.kind);
  // An agent's own mark names the tool; a request from an unknown agent (not Claude or Codex) shows none.
  const knownAgent =
    row.kind.startsWith('agent_') || row.agent === 'claude' || row.agent === 'codex';
  return (
    <div
      className="home-hero relative isolate flex items-center gap-3.5 overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.05] px-4 py-3"
      data-tone={pose.tone}
      style={{ '--mascot-cloud-strength': 0.4 } as React.CSSProperties}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <PillAmbience
          ambience={pose.tone}
          night={nightField(new Date().getHours())}
          still={still}
        />
      </span>
      <span
        aria-hidden="true"
        className="home-orb relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/20"
        data-tone={pose.tone}
      >
        {pose.tone === 'attention' && !still && <span className="home-ring" />}
        {bird ? (
          // A new row or kind is a new bird: its one hop plays again.
          <Lapwing
            key={`${row.kind}-${row.id}`}
            mood={pose.mood}
            moment={still ? null : pose.moment}
            loop={still ? null : pose.loop}
            sweat={false}
            still={still}
            size={38}
          />
        ) : (
          <Icon name="bot" size="sm" className="h-5 w-5 text-white/80" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-semibold text-white/95">{row.title}</span>
        <span className="flex items-center gap-1.5 text-[12px] text-white/65">
          {knownAgent && (
            <AgentLogo agent={row.agent} size={13} className="shrink-0 text-white/85" />
          )}
          <span className="truncate">{detail}</span>
        </span>
      </span>
      {elapsed && (
        <span className="relative flex shrink-0 flex-col items-end leading-tight">
          <span className="font-mono text-[15px] font-semibold text-white/95">{elapsed}</span>
          <span className="text-[11px] text-white/50">{t('home.hero.running')}</span>
        </span>
      )}
      {action}
      {!still && pose.tone !== 'done' && (
        <i aria-hidden="true" className="home-line" data-tone={pose.tone} />
      )}
    </div>
  );
}
