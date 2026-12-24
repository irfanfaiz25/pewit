import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { ShareMark } from '@/features/share/ShareMark';
import type { Doc } from '@/lib/ipc/data';
import type { Share } from '@/lib/ipc/share';
import { ago } from './edited';

interface DocRowProps {
  doc: Doc;
  now: number;
  /** The doc's shared link, if it has one. */
  share?: Share;
  shareBusy?: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onUpdateShare: () => void;
}

/** One doc: a small sheet of paper, its title and file, its shared link, and when it was edited. */
export function DocRow({
  doc,
  now,
  share,
  shareBusy = false,
  onOpen,
  onDelete,
  onUpdateShare,
}: DocRowProps) {
  const { t, i18n } = useTranslation();
  return (
    <li className="group focus-within:bg-card hover:bg-card relative flex min-h-[58px] shrink-0 items-center gap-3.5 rounded-lg px-2 transition-colors">
      <span aria-hidden="true" className="doc-sheet">
        <i />
        <i />
        <i />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 py-1.5">
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('docs.open', { title: doc.title })}
          title={t('docs.openTip')}
          className="min-w-0 flex-[1_1_180px] text-left"
        >
          <span className="block truncate text-[14px] font-semibold">{doc.title}</span>
          <span className="text-ink-2 block truncate text-[12px]">{doc.path}</span>
        </button>
        {share && <ShareMark share={share} disabled={shareBusy} onUpdate={onUpdateShare} />}
      </div>
      <span
        className="text-ink-2 shrink-0 text-right text-[12px] group-focus-within:invisible group-hover:invisible"
        title={t('docs.edited', { when: ago(doc.updatedAt, now, i18n.language) })}
      >
        {ago(doc.updatedAt, now, i18n.language)}
      </span>
      <span className="absolute inset-y-0 right-2 flex items-center">
        <IconButton
          icon="close"
          size="sm"
          label={t('docs.delete', { title: doc.title })}
          tip={t('docs.deleteTip')}
          revealOnHover
          onClick={onDelete}
        />
      </span>
    </li>
  );
}
