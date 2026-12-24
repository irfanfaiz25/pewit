import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { AddLine } from '@/components/ui/AddLine';
import { errorMessageKey } from '@/lib/ipc/data';
import type { SharesControl } from '@/features/share/useShares';
import { DocRow } from './DocRow';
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
  const { t } = useTranslation();
  const { docs, error, lastDeleted } = state;
  const now = useNowMs();

  return (
    <>
      <h2 className="sr-only">{t('docs.title')}</h2>
      <ul aria-label={t('docs.title')} className="-mx-2 flex min-h-0 flex-col overflow-y-auto">
        {docs.length === 0 && !state.loading ? (
          <li className="text-ink-2 px-2 py-3 text-[14px]">{t('docs.empty')}</li>
        ) : (
          docs.map((doc, index) => {
            const share = shares?.enabled ? shares.forItem('doc', doc.id) : undefined;
            return (
              <Fragment key={doc.id}>
                {reveal(
                  2 + Math.min(index, 4),
                  <DocRow
                    doc={doc}
                    now={now}
                    share={share}
                    shareBusy={shares?.busyId !== null}
                    onOpen={() => state.open(doc)}
                    onDelete={() => state.remove(doc)}
                    onUpdateShare={() => {
                      if (share) void shares?.update(share);
                    }}
                  />,
                )}
              </Fragment>
            );
          })
        )}
      </ul>

      {lastDeleted && (
        <ActionLine actions={[{ label: t('docs.undo'), onSelect: state.undoDelete }]}>
          {t('docs.deleted', { title: lastDeleted.title })}
        </ActionLine>
      )}

      <div className="mt-auto shrink-0 pt-3">
        {reveal(
          7,
          <AddLine
            label={t('docs.add')}
            placeholder={t('docs.addPlaceholder')}
            error={error ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') }) : ''}
            onAdd={state.create}
          />,
        )}
      </div>
    </>
  );
}
