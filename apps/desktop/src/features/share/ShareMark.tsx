import { useTranslation } from 'react-i18next';
import { useNowMs } from '@/features/docs/useNowMs';
import type { Share } from '@/lib/ipc/share';
import { endsIn } from './shareTime';

/** "Shared · ends in 6 days": the quiet mark on a doc or note that has a link. Nothing when it has none. */
export function ShareMark({ share }: { share: Share | undefined }) {
  const { t } = useTranslation();
  const now = useNowMs();
  if (!share) return null;
  const left = endsIn(share.expiresAt, now);
  const when = t(`share.${left.key}`, { count: 'count' in left ? left.count : 0 });
  return (
    <span className="text-ink-2 font-mono text-[11px]" title={t('share.markLabel', { when })}>
      {left.key === 'ended' ? t('share.markEnded') : t('share.mark', { when })}
    </span>
  );
}
