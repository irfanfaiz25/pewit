import { useTranslation } from 'react-i18next';
import type { IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { MarkKind } from '@/lib/ipc/findings';
import type { Marking } from './useMarking';

const TOOLS: readonly { kind: MarkKind; icon: IconName }[] = [
  { kind: 'box', icon: 'square' },
  { kind: 'arrow', icon: 'arrowUp' },
  { kind: 'number', icon: 'number' },
  { kind: 'text', icon: 'text' },
  { kind: 'cover', icon: 'cover' },
];

interface MarkToolsProps {
  marking: Marking;
  disabled: boolean;
  /** Also offers no tool at all, to move the picture. */
  canMove?: boolean;
  /** Says what was done, for VoiceOver. */
  onTold: (words: string) => void;
}

/** The tools to draw on a picture with, the same on the card and in the viewer. */
export function MarkTools({ marking, disabled, canMove = false, onTold }: MarkToolsProps) {
  const { t } = useTranslation();
  const { tool, take, undo, redo, canUndo, canRedo, countAgain, removeChosen } = marking;
  const look = (pressed: boolean) => `rounded-full ${pressed ? 'bg-raised text-ink' : ''}`;
  return (
    <div role="toolbar" aria-label={t('findings.card.tools')} className="flex shrink-0 gap-0.5">
      {canMove && (
        <IconButton
          icon="hand"
          label={t('findings.zoom.move')}
          tip={`${t('findings.zoom.move')} (${t('findings.zoom.space')})`}
          aria-pressed={tool === null}
          onClick={() => take(null, false)}
          className={look(tool === null)}
        />
      )}
      {TOOLS.map(({ kind, icon }) => (
        <IconButton
          key={kind}
          icon={icon}
          label={t(`findings.card.tool.${kind}`)}
          aria-pressed={tool === kind}
          disabled={disabled}
          onClick={(event) => take(kind, event.detail === 0)}
          className={look(tool === kind)}
        />
      ))}
      <IconButton
        icon="undo"
        label={t('findings.card.undo')}
        tip={`${t('findings.card.undo')} (⌘Z)`}
        disabled={!canUndo}
        onClick={undo}
        className="ml-2 disabled:opacity-40"
      />
      <IconButton
        icon="redo"
        label={t('findings.card.redo')}
        tip={`${t('findings.card.redo')} (⇧⌘Z)`}
        disabled={!canRedo}
        onClick={redo}
        className="disabled:opacity-40"
      />
      {countAgain && (
        <IconButton
          icon="listOrdered"
          label={t('findings.card.numberAgain')}
          onClick={() => {
            countAgain();
            onTold(t('findings.card.numberedAgain'));
          }}
        />
      )}
      {removeChosen && (
        <IconButton icon="trash" label={t('findings.card.removeMark')} onClick={removeChosen} />
      )}
    </div>
  );
}
