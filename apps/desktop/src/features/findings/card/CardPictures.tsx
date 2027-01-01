import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { PictureStrip } from '../PictureStrip';
import { QuietButton } from './QuietButton';
import { MAX_PICTURES } from './pictures';
import type { FindingCard } from './useFindingCard';

/**
 * All pictures of a finding on its card, from the second one on: which is shown, their order, one more, one less. Its height
 * never changes, because the window is made for it (`STRIP` in `domain/findings/card.rs`).
 */
export function CardPictures({
  card,
  onAdd,
  onRemove,
  onMove,
}: {
  card: FindingCard;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onMove: (id: string, to: number) => void;
}) {
  const { t } = useTranslation();
  const { pictures, picture, at, finding } = card;
  if (!picture) return null;
  const count = pictures.length;
  const full = count >= MAX_PICTURES;
  const place = t(full ? 'findings.pictures.atFull' : 'findings.pictures.at', {
    at: at + 1,
    count,
  });
  const versions = new Map(finding?.pictures.map((one) => [one.id, one.version]));
  return (
    <div className="flex h-[76px] shrink-0 flex-col justify-between">
      <PictureStrip
        pictures={pictures.map(({ id, recording }) => ({
          ...{ id, recording },
          version: versions.get(id) ?? '',
        }))}
        shown={picture.id}
        load={card.thumb}
        onShow={card.showPicture}
        onMove={onMove}
        onRemove={onRemove}
      >
        {!full && (
          <button
            type="button"
            aria-label={t('findings.pictures.add')}
            title={t('findings.pictures.addTip')}
            disabled={card.adding}
            onClick={onAdd}
            className="strip-add"
          >
            <Icon name="plus" />
          </button>
        )}
      </PictureStrip>
      <p className="text-ink-2 flex h-5 items-center gap-1 text-[12px]">
        <span title={place} className="min-w-0 flex-1 truncate tabular-nums">
          {place}
        </span>
        <QuietButton
          aria-label={t('findings.pictures.moveLeft')}
          disabled={at === 0}
          onClick={() => onMove(picture.id, at - 1)}
        >
          ← {t('findings.pictures.move')}
        </QuietButton>
        <QuietButton
          aria-label={t('findings.pictures.moveRight')}
          disabled={at === count - 1}
          onClick={() => onMove(picture.id, at + 1)}
        >
          {t('findings.pictures.move')} →
        </QuietButton>
        <QuietButton onClick={() => onRemove(picture.id)}>
          {t('findings.pictures.remove')}
        </QuietButton>
      </p>
    </div>
  );
}
