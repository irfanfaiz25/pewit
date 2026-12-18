import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import { useNowMs } from '@/features/docs/useNowMs';
import { ShareDialog } from '@/features/share/ShareDialog';
import { ShareQrCode } from '@/features/share/ShareQrCode';
import { endDate } from '@/features/share/shareTime';
import { shareErrorKey } from '@/features/share/shareErrors';
import type { SharesControl } from '@/features/share/useShares';
import type { Share } from '@/lib/ipc/share';

interface SharedLinksSectionProps {
  shares: SharesControl;
}

/**
 * Sharing in Settings: the switch that allows links at all, and every link with Copy, Update and
 * Remove. A link being taken back stays listed (as "Removing…") until the service has confirmed it.
 */
export function SharedLinksSection({ shares }: SharedLinksSectionProps) {
  const { t, i18n } = useTranslation();
  const now = useNowMs();
  const { busyId, error, notice } = shares;
  const [extending, setExtending] = useState<Share | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);

  const nameOf = (share: Share) => share.title || t('share.settings.untitled');
  const stateOf = (share: Share) =>
    share.state === 'removing'
      ? 'removing'
      : share.expiresAt <= now || share.state === 'expired'
        ? 'expired'
        : 'active';

  return (
    <section aria-labelledby="share-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="share-title" className="text-[14px] font-medium">
            {t('share.settings.enabled')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('share.settings.enabledHint')}</p>
        </div>
        <Switch
          label={t('share.settings.enabled')}
          checked={shares.enabled}
          disabled={!shares.loaded || busyId !== null}
          onChange={(next) => void shares.setEnabled(next)}
        />
      </div>

      <p className="text-ink-2 text-[12px]">{t('share.settings.hint')}</p>

      {shares.loaded && shares.shares.length === 0 && (
        <p className="text-ink-2 text-[12px]">{t('share.settings.empty')}</p>
      )}
      {shares.shares.length > 0 && (
        <ul aria-label={t('share.settings.label')} className="flex flex-col gap-1.5">
          {shares.shares.map((share) => {
            const state = stateOf(share);
            const removing = state === 'removing';
            const locked = busyId !== null;
            return (
              <li
                key={share.id}
                className="bg-card border-line flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]">{nameOf(share)}</span>
                  <span className="text-ink-2 block truncate font-mono text-[11px]">
                    {[
                      t(`share.settings.kind.${share.kind}`),
                      t(`share.settings.state.${state}`),
                      state === 'active' && share.changed ? t('share.changed') : null,
                      removing
                        ? null
                        : t('share.settings.ends', {
                            date: endDate(share.expiresAt, i18n.language),
                          }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {removing && (
                    <span className="text-ink-2 block text-[11px]">
                      {t('share.settings.removingHint')}
                    </span>
                  )}
                </span>
                {state === 'active' && (
                  <>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={t('share.settings.copy', { title: nameOf(share) })}
                      onClick={() => void shares.copy(share)}
                      className="text-clay-text h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold disabled:opacity-50"
                    >
                      {t('share.copy')}
                    </button>
                    <button
                      type="button"
                      aria-expanded={qrFor === share.id}
                      aria-label={t('share.settings.qr', { title: nameOf(share) })}
                      onClick={() => setQrFor(qrFor === share.id ? null : share.id)}
                      className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px]"
                    >
                      {t('share.qr.button')}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={t('share.settings.update', { title: nameOf(share) })}
                      onClick={() => void shares.update(share)}
                      className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50"
                    >
                      {t('share.update')}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={t('share.settings.extend', { title: nameOf(share) })}
                      onClick={() => setExtending(share)}
                      className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50"
                    >
                      {t('share.extend')}
                    </button>
                  </>
                )}
                {!removing && (
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={t('share.settings.remove', { title: nameOf(share) })}
                    onClick={() => void shares.revoke(share)}
                    className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50"
                  >
                    {t('share.remove')}
                  </button>
                )}
                {state === 'active' && (
                  <div className="flex basis-full items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-[12px]">{t('share.sync.label')}</span>
                      <span
                        role="status"
                        className={`block font-mono text-[11px] ${
                          share.sync === 'tooLarge' || share.sync === 'stopped'
                            ? 'text-warning'
                            : 'text-ink-2'
                        }`}
                      >
                        {t(`share.sync.state.${share.sync}`)}
                      </span>
                    </span>
                    <Switch
                      label={t('share.sync.switch', { title: nameOf(share) })}
                      checked={share.autoSync}
                      disabled={locked}
                      onChange={(next) => void shares.setAutoSync(share, next)}
                    />
                  </div>
                )}
                {state === 'active' && qrFor === share.id && (
                  <div className="flex basis-full justify-center py-1">
                    <ShareQrCode share={share} shares={shares} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(shareErrorKey(error)) : notice ? t(`share.notice.${notice.kind}`) : ''}
      </p>
      {extending && (
        <ShareDialog
          kind={extending.kind}
          itemId={extending.itemId}
          title={nameOf(extending)}
          shares={shares}
          extend={extending}
          onClose={() => setExtending(null)}
        />
      )}
    </section>
  );
}
