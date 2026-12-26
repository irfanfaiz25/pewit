import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import type { FindingCardApi } from '@/lib/ipc/findings';
import { BROWSER_NAME, detailsOf, type PageOffer } from '../page';
import type { FindingCard } from './useFindingCard';

interface PlaceFieldsProps {
  card: FindingCard;
  /** The browser that may be asked for its page, when macOS does not allow it yet. */
  offer: PageOffer | null;
  api: Pick<FindingCardApi, 'browserPage' | 'openAutomation'>;
  /** The look of a field of the card. */
  field: string;
}

/**
 * Where a finding was seen (D-160): the address, which the person can change, and a line with the title of the page and the
 * system, which they can remove. macOS asks about a browser only after a click on "Fill in from …".
 */
export function PlaceFields({ card, offer, api, field }: PlaceFieldsProps) {
  const { t } = useTranslation();
  const { form, edit, fillPage } = card;
  const [access, setAccess] = useState(offer?.access ?? null);
  const [asking, setAsking] = useState(false);
  const details = detailsOf(form);

  const ask = async () => {
    if (!offer) return;
    setAsking(true);
    try {
      const page = await api.browserPage(offer.browser);
      if (page.access === 'denied') {
        setAccess('denied');
        return;
      }
      setAccess(null);
      fillPage(page);
    } catch {
      // The address can still be pasted.
      setAccess(null);
    } finally {
      setAsking(false);
    }
  };

  const name = offer ? BROWSER_NAME[offer.browser] : '';
  const offered = offer !== null && access !== null && !form.address;
  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        <input
          value={form.address}
          maxLength={2048}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => edit({ address: event.target.value })}
          aria-label={t('findings.card.address')}
          placeholder={t(
            offered && access === 'denied'
              ? 'findings.card.addressDenied'
              : 'findings.card.addressHint',
            { browser: name },
          )}
          title={form.address || undefined}
          className={`${field} h-9 min-w-0 flex-1 text-[13px]`}
        />
        {offered && access === 'ask' && (
          <PillButton size="sm" disabled={asking} onClick={() => void ask()}>
            {t('findings.card.fillFrom', { browser: name })}
          </PillButton>
        )}
        {offered && access === 'denied' && (
          <PillButton size="sm" onClick={() => void api.openAutomation().catch(() => undefined)}>
            {t('findings.card.openPermission')}
          </PillButton>
        )}
      </div>
      {details && (
        <div className="text-ink-2 flex h-[18px] shrink-0 items-center gap-1 pl-3 text-[12px]">
          <p className="min-w-0 truncate" title={details}>
            <span className="sr-only">{t('findings.card.details')}: </span>
            {details}
          </p>
          <IconButton
            icon="close"
            label={t('findings.card.removeDetails')}
            onClick={() => edit({ pageTitle: '', system: '' })}
          />
        </div>
      )}
    </>
  );
}
