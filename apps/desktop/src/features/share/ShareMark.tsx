import { useTranslation } from 'react-i18next';
import { useNowMs } from '@/features/docs/useNowMs';
import type { Share } from '@/lib/ipc/share';
import { endsIn } from './shareTime';

interface ShareMarkProps {
  share: Share | undefined;
  /** When given, a link whose item changed shows "Update link" beside the mark. */
  onUpdate?: () => void;
  disabled?: boolean;
  /** Only the state, without when it ends (the tooltip has that): beside a name that needs the room. */
  brief?: boolean;
}

/**
 * "Shared · ends in 6 days": the quiet mark on a doc or note that has a link. After an edit it says "Changed
 * since shared" first, with Update link one click away. Where there is little room the text is cut at its end (the
 * tooltip has all of it) and the button stays whole. Nothing when there is no link.
 */
export function ShareMark({ share, onUpdate, disabled = false, brief = false }: ShareMarkProps) {
  const { t } = useTranslation();
  const now = useNowMs();
  if (!share) return null;
  const left = endsIn(share.expiresAt, now);
  const ended = left.key === 'ended';
  // One that works until everything is done has an end that moves; only the waiting is worth a word.
  const when =
    share.untilDone && !ended
      ? t('share.untilDone')
      : t(`share.${left.key}`, { count: 'count' in left ? left.count : 0 });
  const changed = share.changed && !ended;
  const label = t('share.markLabel', { when });
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      <span
        className="text-ink-2 min-w-0 truncate text-[12px]"
        title={changed ? `${t('share.changed')} · ${label}` : label}
      >
        {ended
          ? t('share.markEnded')
          : changed
            ? brief
              ? t('share.changed')
              : `${t('share.changed')}, ${when}`
            : share.waiting
              ? t('share.waiting')
              : brief
                ? t('share.markShort')
                : t('share.mark', { when })}
      </span>
      {changed && onUpdate && (
        <button
          type="button"
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            onUpdate();
          }}
          className="text-clay-text shrink-0 text-[12px] font-semibold whitespace-nowrap underline disabled:opacity-50"
        >
          {t('share.update')}
        </button>
      )}
    </span>
  );
}
