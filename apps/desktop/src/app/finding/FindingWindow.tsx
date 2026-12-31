import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FindingCardView } from '@/features/findings/card/FindingCardView';
import { useFindingCard } from '@/features/findings/card/useFindingCard';
import type { PageOffer, ShotProblem } from '@/features/findings/page';
import { tauriFindingCardApi, waitingFindingCardApi } from '@/lib/ipc/findings';

interface FindingWindowProps {
  findingId: string;
  problem: ShotProblem | null;
  /** The picture is still being taken; the finding comes in a moment. */
  waiting?: boolean;
  /** The browser that may be asked for its page. */
  offer?: PageOffer | null;
}

/** The window of one finding (`?w=finding&finding=<id>[&waiting=1][&problem=permission|picture|recording][&browser=dia&access=ask|denied]`, D-155). */
export function FindingWindow({
  findingId,
  problem,
  waiting = false,
  offer = null,
}: FindingWindowProps) {
  const { t } = useTranslation();
  const api = waiting ? waitingFindingCardApi : tauriFindingCardApi;
  const savedWords = useCallback(
    (title: string, project: string | null) => ({
      title: project ? t('findings.savedIn', { project }) : t('findings.saved'),
      detail: title,
    }),
    [t],
  );
  const card = useFindingCard(api, findingId, savedWords);

  const isDraft = card.finding?.state === 'draft';
  const { leave } = card;
  useEffect(() => {
    // A finding that is being changed waits, hidden, and comes back when the picture is taken.
    if (!isDraft) return;
    let off: (() => void) | undefined;
    let gone = false;
    void tauriFindingCardApi
      .onLeave(() => void leave())
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      });
    return () => {
      gone = true;
      off?.();
    };
  }, [isDraft, leave]);

  return <FindingCardView card={card} problem={problem} offer={offer} api={api} />;
}
