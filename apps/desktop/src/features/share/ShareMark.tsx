import { useTranslation } from 'react-i18next';
import { useNowMs } from '@/features/docs/useNowMs';
import type { Share } from '@/lib/ipc/share';
import { endsIn } from './shareTime';

interface ShareMarkProps {
  share: Share | undefined;
  /** When given, a link whose item changed shows "Update link" beside the mark. */
  onUpdate?: () => void;
  disabled?: boolean;
}

/**
 * "Shared · ends in 6 days": the quiet mark on a doc or note that has a link. After an edit it says "Changed
 * since shared", with Update link one click away. Nothing when there is no link.
 */
export function ShareMark({ share, onUpdate, disabled = false }: ShareMarkProps) {
  const { t } = useTranslation();
  const now = useNowMs();
  if (!share) return null;
  const left = endsIn(share.expiresAt, now);
  const ended = left.key === 'ended';
  const when = t(`share.${left.key}`, { count: 'count' in left ? left.count : 0 });
  const changed = share.changed && !ended;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-ink-2 font-mono text-[11px]" title={t('share.markLabel', { when })}>
        {ended ? t('share.markEnded') : t('share.mark', { when })}
        {changed && ` · ${t('share.changed')}`}
      </span>
      {changed && onUpdate && (
        <button
          type="button"
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            onUpdate();
          }}
          className="text-clay-text font-mono text-[11px] font-semibold underline disabled:opacity-50"
        >
          {t('share.update')}
        </button>
      )}
    </span>
  );
}
