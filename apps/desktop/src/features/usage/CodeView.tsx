import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { CODEX, limitsOf, originOf, originsOf, windowsOf } from './codeWindows';
import { ProjectTicks } from './ProjectTicks';
import { SessionRows } from './SessionRows';
import { TodayStats } from './TodayStats';
import { UsageDial } from './UsageDial';
import type { Usage } from './useUsage';

export type CodeViewKind = 'sessions' | 'today' | 'projects';
const VIEWS: readonly CodeViewKind[] = ['sessions', 'today', 'projects'];
/** Projects beside the other views, and in their own one. */
const FEW_PROJECTS = 2;
const MOST_PROJECTS = 8;
/** The choice of every source together, among the names of the sources. */
const ALL = '';

interface CodeViewProps {
  usage: Usage;
  view: CodeViewKind;
  onView: (view: CodeViewKind) => void;
  /** Opens Settings → Agent usage (the budget, the switch). */
  onOpenSettings: () => void;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** The moment "ago" is measured from (a prop so a test can fix it). */
  now?: number;
}

/**
 * The Code tab (Phase 17D, D-103, D-117, D-148): how much of the limits the agents used in the last 5 hours and 7
 * days, the projects that used the most, the newest sessions, and the day's or week's totals. Read-only: it never sends
 * anything to an agent. While the reader is off it says what it would read and offers the switch.
 */
export function CodeView({ usage, view, onView, onOpenSettings, focusable, now }: CodeViewProps) {
  const { t } = useTranslation();
  const tab = focusable ? 0 : -1;
  const at = now ?? usage.now;
  // Which origin the tab is about; ALL is every one of them (D-122).
  const [chosen, setChosen] = useState(ALL);
  const { enabled, status, summary, sessions } = usage;

  if (enabled === null) return <div aria-busy="true" className="min-h-24 flex-1" />;

  const failed = usage.failed && (
    <p role="status" className="text-ink-2 text-[12px]">
      {t('code.failed')}
    </p>
  );

  if (!enabled) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 pt-1">
        <h2 className="sr-only">{t('code.title')}</h2>
        <p className="text-[17px] leading-6 font-semibold">{t('code.off.what')}</p>
        <p className="text-ink-2 text-[13px]">{t('code.off.privacy')}</p>
        <div className="mt-1 flex items-center gap-2">
          <PillButton
            tone="ember"
            tabIndex={tab}
            disabled={usage.busy}
            onClick={() => void usage.setEnabled(true)}
          >
            {t('code.off.turnOn')}
          </PillButton>
          <PillButton tabIndex={tab} onClick={onOpenSettings}>
            {t('code.settings')}
          </PillButton>
        </div>
        {failed}
      </div>
    );
  }

  const origins = originsOf(sessions, summary);
  const origin = origins.includes(chosen) ? chosen : null;
  const shown = origin === null ? sessions : sessions.filter((s) => originOf(s) === origin);
  const account = summary && limitsOf(summary, origin);
  const empty = status !== null && status.sessions === 0 && !status.reading;
  const projects = summary?.byFolder ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <h2 className="sr-only">{t('code.title')}</h2>
      {status?.denied && (
        <p role="alert" className="text-clay-text text-[12px]">
          {t('code.denied')}
        </p>
      )}
      {status?.reading && (
        <p role="status" className="text-ink-2 text-[12px]">
          {t('code.reading')}
        </p>
      )}

      {origins.length > 1 && (
        <SegmentedControl
          look="text"
          label={t('code.origins.label')}
          options={[ALL, ...origins]}
          value={origin ?? ALL}
          onChange={setChosen}
          renderOption={(option) => option || t('code.origins.all')}
          focusable={focusable}
        />
      )}

      {summary && account && (account.limits || !account.only) && (
        <UsageDial
          windows={windowsOf(summary, account, at)}
          reportedAt={account.limits?.updatedAt ?? null}
          now={at}
          focusable={focusable}
          onSetBudget={onOpenSettings}
        />
      )}
      {account?.only && !account.limits && (
        <p className="text-ink-2 py-3 text-[13px]">
          {origin === CODEX ? t('code.ring.codexNone') : t('code.ring.noReport', { name: origin })}
        </p>
      )}
      {origin === null && view !== 'projects' && projects.length > 0 && (
        <ProjectTicks
          groups={projects.slice(0, FEW_PROJECTS)}
          range="today"
          label={t('code.bars.label')}
        />
      )}

      <div className="flex shrink-0 items-center justify-between">
        <SegmentedControl
          look="text"
          label={t('code.views.label')}
          options={VIEWS}
          value={view}
          onChange={onView}
          renderOption={(option) => t(`code.views.${option}`)}
          focusable={focusable}
        />
        <button
          type="button"
          tabIndex={tab}
          onClick={onOpenSettings}
          className="text-ink-2 hover:text-ink h-7 cursor-default text-[13px]"
        >
          {t('code.settings')}
        </button>
      </div>

      {empty && <p className="text-ink-2 text-[13px]">{t('code.empty')}</p>}
      {view === 'sessions' && shown.length > 0 && (
        <SessionRows sessions={shown} now={at} active={focusable} />
      )}
      {view !== 'sessions' && origin !== null && (
        <p className="text-ink-2 text-[12px]">{t('code.origins.totalsNote')}</p>
      )}
      {view === 'today' && summary && summary.total.messages > 0 && (
        <TodayStats summary={summary} />
      )}
      {view === 'today' && summary && summary.total.messages === 0 && !empty && (
        <p className="text-ink-2 text-[13px]">{t('code.noneToday')}</p>
      )}
      {view === 'projects' && projects.length > 0 && (
        <div className="min-h-0 overflow-y-auto">
          <ProjectTicks
            groups={projects.slice(0, MOST_PROJECTS)}
            range="week"
            label={t('code.views.projects')}
          />
        </div>
      )}
      {failed}
    </div>
  );
}
