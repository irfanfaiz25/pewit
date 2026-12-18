import type { TFunction } from 'i18next';
import { endDate } from './shareTime';
import type { ShareNotice } from './useShares';

/** What the island says about a notice: the headline, and when the link ends if that helps. */
export function islandNotice(
  notice: ShareNotice,
  t: TFunction,
  language: string,
): { title: string; detail: string } {
  const title = t(`share.notice.${notice.kind}`);
  const gives =
    notice.kind === 'created' ||
    notice.kind === 'copied' ||
    notice.kind === 'updated' ||
    notice.kind === 'extended';
  const detail = gives
    ? t('share.notice.ends', { date: endDate(notice.share.expiresAt, language) })
    : '';
  return { title, detail };
}
