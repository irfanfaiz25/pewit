import { Icon } from '@/components/ui/Icon';

/**
 * The minutes until a prayer in the closed notch (D-169). There is no room for its name beside a camera housing: the strip
 * under the pointer says it, and so does the notch button for VoiceOver.
 */
export function PillPrayer({ minutes }: { minutes: number }) {
  return (
    <span
      data-testid="pill-prayer"
      className="text-clay-text flex items-center gap-0.5 text-[11px] leading-5 font-semibold tabular-nums"
    >
      <Icon name="moon" size="sm" className="h-3 w-3" />
      {minutes}
    </span>
  );
}
