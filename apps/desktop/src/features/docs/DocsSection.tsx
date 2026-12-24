import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { KeyHint } from '@/components/ui/KeyHint';
import { usePanelSize } from '@/features/panel/panelSize';
import { errorMessageKey } from '@/lib/ipc/data';
import { ShareMark } from '@/features/share/ShareMark';
import type { SharesControl } from '@/features/share/useShares';
import { ago } from './edited';
import { useNowMs } from './useNowMs';
import type { DocsState } from './useDocs';

interface DocsSectionProps {
  state: DocsState;
  /** Lets a panel animate each part in; the default shows the part as it is. */
  reveal?: (index: number, node: ReactNode) => ReactNode;
  /** The links to shared docs, for the mark on a row. */
  shares?: SharesControl;
}

const plain = (_index: number, node: ReactNode) => node;

/** The docs of the active Space, the undo offer and a line to start a new doc. Shared by both panels. */
export function DocsSection({ state, reveal = plain, shares }: DocsSectionProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const { docs, error, lastDeleted } = state;
  const now = useNowMs();
  const [title, setTitle] = useState('');

  const submit = async () => {
    const line = title.trim();
    if (!line) return;
    if (await state.create(line)) setTitle('');
  };

  return (
    <>
      {reveal(
        1,
        <div className="flex items-end justify-between">
          <h2 className="font-serif text-[28px] leading-8 italic">{t('docs.title')}</h2>
          <span className="text-ink-2 pb-1 font-mono text-[11px]">
            {t('docs.count', { count: docs.length })}
          </span>
        </div>,
      )}

      <ul
        aria-label={t('docs.title')}
        className="-mx-1 mt-3 flex min-h-0 flex-col gap-2 overflow-y-auto px-1"
      >
        {docs.length === 0 && !state.loading ? (
          <li className="text-ink-2 px-1 py-3 text-[14px]">{t('docs.empty')}</li>
        ) : (
          docs.map((doc, index) => (
            <Fragment key={doc.id}>
              {reveal(
                2 + Math.min(index, 4),
                <li className="group bg-card border-line flex items-center gap-2 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => state.open(doc)}
                      aria-label={t('docs.open', { title: doc.title })}
                      title={t('docs.openTip')}
                      className="block w-full text-left"
                    >
                      <span className="block truncate text-[14px] font-semibold">{doc.title}</span>
                      <span className="text-ink-2 block truncate font-mono text-[11px]">
                        {t('docs.path', { path: doc.path })} ·{' '}
                        {t('docs.edited', { when: ago(doc.updatedAt, now, i18n.language) })}
                      </span>
                    </button>
                    {shares?.enabled && (
                      <ShareMark
                        share={shares.forItem('doc', doc.id)}
                        disabled={shares.busyId !== null}
                        onUpdate={() => {
                          const link = shares.forItem('doc', doc.id);
                          if (link) void shares.update(link);
                        }}
                      />
                    )}
                  </div>
                  <IconButton
                    icon="close"
                    size="sm"
                    label={t('docs.delete', { title: doc.title })}
                    tip={t('docs.deleteTip')}
                    revealOnHover
                    onClick={() => state.remove(doc)}
                  />
                </li>,
              )}
            </Fragment>
          ))
        )}
      </ul>

      {lastDeleted && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">{t('docs.deleted', { title: lastDeleted.title })}</span>
          <button
            type="button"
            onClick={state.undoDelete}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('docs.undo')}
          </button>
        </div>
      )}

      <div className="shrink-0 pt-2">
        {reveal(
          7,
          <div>
            <div className="field bg-raised border-line flex h-11 items-center gap-2 rounded-lg border px-4">
              <span aria-hidden="true" className="text-clay-text text-[18px] leading-none">
                +
              </span>
              <input
                value={title}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void submit();
                  }
                }}
                aria-label={t('docs.add')}
                placeholder={t('docs.addPlaceholder')}
                className="text-ink placeholder:text-ink-2 min-w-0 flex-1 bg-transparent text-[14px] outline-none"
              />
              {!narrow && <KeyHint>↵</KeyHint>}
            </div>
            <p
              role={error ? 'alert' : 'status'}
              className="text-warning mt-1.5 min-h-4 px-1 font-mono text-[11px]"
            >
              {error ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') }) : ''}
            </p>
          </div>,
        )}
      </div>
    </>
  );
}
