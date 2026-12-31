import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import type { Workspace } from './useWorkspace';

/** What was just done to todos, with Undo; nothing when there is nothing to undo. */
export function UndoLine({
  workspace,
}: {
  workspace: Pick<Workspace, 'lastUndo' | 'undo' | 'spaces'>;
}) {
  const { t } = useTranslation();
  const { lastUndo, undo, spaces } = workspace;
  if (!lastUndo) return null;
  const space = spaces.find((item) => item.id === lastUndo.spaceId)?.name ?? '';
  return (
    <ActionLine actions={[{ label: t('todos.undo'), onSelect: undo }]}>
      {lastUndo.count === 1
        ? t(`todos.undoable.${lastUndo.kind}`, { title: lastUndo.title, space })
        : t(`todos.undoable.${lastUndo.kind}Many`, { count: lastUndo.count, space })}
    </ActionLine>
  );
}
