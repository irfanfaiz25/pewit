import type { TickTone } from '@/components/ui/ticks/TickDial';
import type { DayRange } from '@/features/island/moments';
import { gaugeTone } from '@/features/usage/format';
import type { Mood } from './mood';

/** The line of ticks at the foot of the closed notch: how many, how much is lit, and what the colour means. */
export interface StatusTicks {
  about: 'needsYou' | 'limit' | 'day';
  count: number;
  share: number;
  tone: TickTone;
}

/** The 5 hour limit in ticks of 5 minutes, as in the dials. */
const LIMIT_TICKS = 60;

/**
 * What the line says (D-148), by the bird's mood so the two never disagree: all ember while something waits for the
 * person, the 5 hour limit while an agent works (when it is known), and else how much of the day has gone by.
 */
export function statusTicksOf(
  mood: Mood,
  fiveHour: number | null,
  range: DayRange,
  now: number,
): StatusTicks {
  const count = Math.max(1, Math.round((range.to - range.from) / range.step));
  if (mood === 'needsYou' || mood === 'approval') {
    return { about: 'needsYou', count, share: 1, tone: 'ember' };
  }
  if (mood === 'working' && fiveHour !== null) {
    const tone = gaugeTone(fiveHour, 'ok');
    return {
      about: 'limit',
      count: LIMIT_TICKS,
      share: fiveHour / 100,
      tone: tone === 'none' ? 'paper' : tone,
    };
  }
  const share = Math.min(1, Math.max(0, (now - range.from) / (range.to - range.from)));
  return { about: 'day', count, share, tone: 'paper' };
}
