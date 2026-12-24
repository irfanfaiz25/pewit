import type { RingShape } from '@/components/ui/ticks/geometry';

/** The two limits as rings of ticks (D-148): one tick is 5 minutes of the 5 hours, or 4 hours of the 7 days. */
export const FIVE_HOUR_RING: RingShape & { weight: number } = {
  count: 60,
  inner: 78,
  outer: 97,
  weight: 3.6,
};
export const SEVEN_DAY_RING: RingShape & { weight: number } = {
  count: 42,
  groups: 7,
  inner: 58,
  outer: 69,
  weight: 3.2,
};
