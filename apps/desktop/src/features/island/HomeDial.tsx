import { useTranslation } from 'react-i18next';
import { TickDial, type DialRing } from '@/components/ui/ticks/TickDial';
import {
  formatDuration,
  formatTokens,
  gaugeTone,
  windowShare,
  type GaugeTone,
} from '@/features/usage/format';
import { FIVE_HOUR_RING, SEVEN_DAY_RING } from '@/features/usage/rings';
import type { HomeUsage } from '@/features/usage/homeUsage';

interface HomeDialProps {
  usage: HomeUsage;
  focusable: boolean;
  onOpen: () => void;
}

const toneOf = (tone: GaugeTone) => (tone === 'none' ? 'paper' : tone);

/** Agent usage on Home (D-148): the 5 hour ring, the 7 day one inside it, and when it starts again. Opens the Code tab. */
export function HomeDial({ usage, focusable, onOpen }: HomeDialProps) {
  const { t, i18n } = useTranslation();
  const { percent, week } = usage;
  const rings: DialRing[] = [
    {
      ...FIVE_HOUR_RING,
      share: (percent ?? 0) / 100,
      tone: toneOf(gaugeTone(percent ?? 0, usage.level)),
      clock: usage.clock,
    },
  ];
  if (week !== null) {
    rings.push({
      ...SEVEN_DAY_RING,
      share: week / 100,
      tone: toneOf(gaugeTone(week, windowShare(week, 100).level)),
      clock: usage.weekClock,
    });
  }
  const middle = percent === null ? formatTokens(usage.usedFiveHour, i18n.language) : `${percent}%`;
  const said =
    percent === null
      ? t('home.usage.used', { tokens: middle })
      : usage.account
        ? t('home.usage.account', { percent, account: usage.account })
        : t('home.usage.percent', { percent });
  const resets = usage.resetsIn
    ? t('home.usage.resets', { in: formatDuration(usage.resetsIn, i18n.language) })
    : '';
  return (
    <button
      type="button"
      tabIndex={focusable ? 0 : -1}
      aria-label={[t('home.usage.open'), said, resets].filter(Boolean).join('. ')}
      onClick={onOpen}
      className="flex w-[226px] shrink-0 cursor-default items-center gap-4 rounded-lg text-left"
    >
      <TickDial size={108} rings={rings}>
        <span className="figures text-[16px] font-semibold">{middle}</span>
      </TickDial>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[14px] font-semibold">
          {usage.account ?? t('home.usage.title')}
        </span>
        <span className="text-ink-2 text-[12px] leading-[17px] text-balance">
          {resets || t('home.usage.window')}
        </span>
      </span>
    </button>
  );
}
