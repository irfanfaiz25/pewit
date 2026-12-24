import { useTranslation } from 'react-i18next';
import { WorkBars } from '@/components/ui/WorkBars';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { useReducedMotion } from '@/lib/motion';
import type { UsageSessionView } from '@/lib/ipc/usage';
import { originOf } from './codeWindows';
import { formatTokens, timeAgo } from './format';

interface SessionRowsProps {
  sessions: readonly UsageSessionView[];
  now: number;
  /** The panel is open: only then may anything move. */
  active: boolean;
}

/** The newest sessions (D-117), one line each: what it does, where, and what it used. There is nothing to press. */
export function SessionRows({ sessions, now, active }: SessionRowsProps) {
  const { t, i18n } = useTranslation();
  const still = useReducedMotion() || !active;
  return (
    <ul aria-label={t('code.views.sessions')} className="min-h-0 overflow-y-auto">
      {sessions.map((session) => {
        const name = originOf(session);
        const waiting = session.state === 'waiting';
        return (
          <li
            key={`${session.provider}-${session.sessionId}`}
            data-state={session.state}
            className="flex h-9 items-center gap-3 text-[14px]"
          >
            <span className="grid w-[18px] shrink-0 place-items-center">
              {session.state === 'working' ? (
                <WorkBars still={still} />
              ) : (
                <span
                  aria-hidden="true"
                  className="state-dot"
                  data-kind={`agent_${session.state}`}
                />
              )}
            </span>
            <span className="min-w-0 shrink-0 max-w-[45%] truncate font-semibold">
              {session.folder || name}
            </span>
            <AgentLogo
              agent={session.provider === 'codex' ? 'codex' : name}
              size={13}
              className="-mr-1 shrink-0"
            />
            <span
              className={`min-w-0 flex-1 truncate text-[12px] ${waiting ? 'text-clay-text font-semibold' : 'text-ink-2'}`}
            >
              {t(`code.state.${session.state}`, { name })}
              {session.model ? `, ${session.model}` : ''}
            </span>
            <span className="text-ink-2 shrink-0 text-[12px]">
              {timeAgo(session.lastAt, now, i18n.language)}
            </span>
            <span className="figures w-16 shrink-0 text-right text-[12px] font-medium">
              {formatTokens(session.budgetTokens, i18n.language)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
