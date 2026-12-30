import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { Switch } from '@/components/ui/Switch';
import { useNowMs } from '@/features/docs/useNowMs';
import { ShareDialog } from '@/features/share/ShareDialog';
import { ShareQrCode } from '@/features/share/ShareQrCode';
import { endDate } from '@/features/share/shareTime';
import { shareErrorKey } from '@/features/share/shareErrors';
import type { SharesControl } from '@/features/share/useShares';
import { showsFindings, type Share } from '@/lib/ipc/share';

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
                      // "3 findings" says what it is by itself.
                      showsFindings(share.kind) ? null : t(`share.settings.kind.${share.kind}`),
                      share.docs > 0 ? t('share.docs', { count: share.docs }) : null,
                      share.kind === 'todos' ? t('share.items', { count: share.items }) : null,
                      showsFindings(share.kind)
                        ? t('share.findings.count', { count: share.items })
                        : null,
                      t(`share.settings.state.${state}`),
                      state === 'active' && share.changed ? t('share.changed') : null,
                      share.waiting && state === 'active' ? t('share.waiting') : null,
                      removing
                        ? null
                        : share.untilDone && state === 'active'
                          ? t('share.untilDone')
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
                    {share.changed && (
                      // The likely next step after an edit stays one click away; otherwise it is in the menu.
                      <button
                        type="button"
                        disabled={locked}
                        aria-label={t('share.settings.update', { title: nameOf(share) })}
                        onClick={() => void shares.update(share)}
                        className="text-ink hover:text-clay-text h-7 shrink-0 rounded-md px-2 text-[12px] font-medium disabled:opacity-50"
                      >
                        {t('share.update')}
                      </button>
                    )}
                  </>
                )}
                {!removing && (
                  <DropdownMenu
                    label={t('share.settings.more', { title: nameOf(share) })}
                    align="end"
                    disabled={locked}
                    className="text-ink-2 hover:text-ink grid h-7 w-7 shrink-0 place-items-center rounded-md disabled:opacity-40"
                    items={[
                      {
                        key: 'copyText',
                        label: t('share.copyText'),
                        disabled: state !== 'active',
                        onSelect: () => void shares.copyText(share),
                      },
                      {
                        key: 'qr',
                        label: qrFor === share.id ? t('share.qr.hide') : t('share.qr.button'),
                        disabled: state !== 'active',
                        onSelect: () => setQrFor(qrFor === share.id ? null : share.id),
                      },
                      {
                        key: 'update',
                        label: t('share.update'),
                        disabled: state !== 'active',
                        onSelect: () => void shares.update(share),
                      },
                      ...(share.untilDone
                        ? []
                        : [
                            {
                              key: 'extend',
                              label: t('share.extend'),
                              disabled: state !== 'active',
                              onSelect: () => setExtending(share),
                            },
                          ]),
                      ...(showsFindings(share.kind)
                        ? [
                            {
                              key: 'answers',
                              label: t('share.findings.answers'),
                              checkbox: true,
                              checked: share.answers,
                              disabled: state !== 'active',
                              onSelect: () => void shares.setAnswers(share, !share.answers),
                            },
                            {
                              key: 'writing',
                              label: t('share.findings.writing'),
                              checkbox: true,
                              checked: share.answers && share.writing,
                              disabled: state !== 'active' || !share.answers,
                              onSelect: () => void shares.setWriting(share, !share.writing),
                            },
                          ]
                        : []),
                      {
                        key: 'remove',
                        label: t('share.remove'),
                        separatorBefore: true,
                        onSelect: () => void shares.revoke(share),
                      },
                    ]}
                  >
                    <Icon name="more" size="sm" />
                  </DropdownMenu>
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
                        {showsFindings(share.kind) && share.sync === 'off'
                          ? t('share.findings.syncOff')
                          : t(`share.sync.state.${share.sync}`)}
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
