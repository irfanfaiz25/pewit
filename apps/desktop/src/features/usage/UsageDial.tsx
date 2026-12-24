import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { TickDial, type DialRing } from '@/components/ui/ticks/TickDial';
import type { WindowInfo } from './codeWindows';
import { formatDuration, formatTokens, timeAgo } from './format';
import { FIVE_HOUR_RING, SEVEN_DAY_RING } from './rings';

/** After this long without a report, the limits may be behind: say so (D-124). */
const STALE_MS = 30 * 60 * 1000;

interface UsageDialProps {
  /** One or two windows, outer ring first. */
  windows: [WindowInfo, ...WindowInfo[]];
  /** When the limits were reported (ms); null for the person's own budget. */
  reportedAt: number | null;
  now: number;
  focusable: boolean;
  onSetBudget: () => void;
}

const nameOf = (info: WindowInfo, t: TFunction) =>
  'count' in info.name
    ? t(`code.ring.${info.name.key}`, { count: info.name.count })
    : t(`code.ring.${info.name.key}`);

/**
 * How much of the limits is used (D-126, D-148): the first window as the outer ring and the second inside it, a white
 * mark where the clock of each one is, and beside them the numbers, the reset, and where this pace would end.
 */
export function UsageDial({ windows, reportedAt, now, focusable, onSetBudget }: UsageDialProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [first] = windows;
  const rings = windows.map((info, index): DialRing => ({
    ...(index === 0 ? FIVE_HOUR_RING : SEVEN_DAY_RING),
    share: info.fraction,
    tone: info.tone === 'none' ? 'paper' : info.tone,
    clock: info.clock,
  }));
  const said = (info: WindowInfo) => {
    const values = { window: nameOf(info, t), percent: info.percent };
    if (info.resetsIn !== null) {
      return t('code.ring.exactLabel', {
        ...values,
        time: formatDuration(info.resetsIn, language),
      });
    }
    return info.level === 'none'
      ? t('code.ring.noBudgetLabel', { ...values, used: formatTokens(info.used, language) })
      : t('code.ring.label', values);
  };
  const figure = (info: WindowInfo) =>
    info.level === 'none' ? formatTokens(info.used, language) : `${info.percent}%`;

  return (
    <div className="flex shrink-0 items-center gap-8">
      <TickDial size={176} rings={rings} label={windows.map(said).join('. ')}>
        <span className="figures text-[27px] font-semibold">{figure(first)}</span>
      </TickDial>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {windows.map((info) => (
          <div key={info.slot} className="min-w-0">
            <p className="flex items-baseline gap-2 font-semibold">
              <i aria-hidden="true" className="tone-bar" data-tone={info.tone} />
              <span className="min-w-0 flex-1 truncate text-[14px]">{nameOf(info, t)}</span>
              <span className="figures text-[21px] leading-6">{figure(info)}</span>
            </p>
            <WindowLine info={info} focusable={focusable} onSetBudget={onSetBudget} />
          </div>
        ))}
        {reportedAt !== null && <Freshness updatedAt={reportedAt} now={now} />}
      </div>
    </div>
  );
}

/** The line under a window's name: its state, when it starts again and where this pace ends, or the budget. */
function WindowLine({
  info,
  focusable,
  onSetBudget,
}: {
  info: WindowInfo;
  focusable: boolean;
  onSetBudget: () => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  if (info.level === 'none') {
    return (
      <button
        type="button"
        tabIndex={focusable ? 0 : -1}
        onClick={onSetBudget}
        className="text-ink-2 hover:text-ink cursor-default text-[12px]"
      >
        {t('code.ring.setBudget')}
      </button>
    );
  }
  const state =
    info.level === 'over'
      ? t('code.ring.over')
      : info.level === 'warn'
        ? t('code.ring.headsUp')
        : null;
  const facts =
    info.resetsIn === null
      ? [
          t('code.ring.of', {
            used: formatTokens(info.used, language),
            budget: formatTokens(info.budget, language),
          }),
        ]
      : [
          t('code.ring.resetsIn', { time: formatDuration(info.resetsIn, language) }),
          info.projected === null
            ? null
            : info.projected >= 100
              ? t('code.ring.paceOver')
              : t('code.ring.pace', { percent: info.projected }),
        ];
  return (
    <p className="text-ink-2 text-[12px] leading-[17px]">
      {state && <span className="text-clay-text font-semibold">{state}. </span>}
      <span>{facts.filter(Boolean).join('. ')}</span>
    </p>
  );
}

/**
 * When the shown limits were reported. Claude Code's status line and APX each hear only their own sessions, so the
 * newest report can still be behind work done elsewhere.
 */
function Freshness({ updatedAt, now }: { updatedAt: number; now: number }) {
  const { t, i18n } = useTranslation();
  const stale = now - updatedAt > STALE_MS;
  return (
    <p className={`text-[11px] ${stale ? 'text-clay-text' : 'text-ink-2'}`}>
      {t(stale ? 'code.ring.stale' : 'code.ring.reportedAt', {
        time: timeAgo(updatedAt, now, i18n.language),
      })}
    </p>
  );
}
