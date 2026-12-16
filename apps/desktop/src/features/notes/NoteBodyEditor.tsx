import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { openWebLink } from '@/lib/openLink';
import { EditorToolbar } from '@/features/docs/editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from '@/features/docs/editor/MarkdownEditor';

export interface NoteBodyEditorProps {
  initialText: string;
  onChange: (text: string) => void;
  /** Cmd+Enter: saves the note. */
  onSubmit: () => void;
  /** Lets the note read the selection (for Make tasks). */
  control?: RefObject<EditorControl | null>;
}

/**
 * The body of a note being edited (D-070): the docs' live-preview Markdown editor in its compact
 * look, with the formatting toolbar under it. Loaded on first use (`React.lazy`), so the editor
 * code is not in the panel's start-up bundle.
 */
export default function NoteBodyEditor({
  initialText,
  onChange,
  onSubmit,
  control,
}: NoteBodyEditorProps) {
  const { t } = useTranslation();
  const own = useRef<EditorControl>(null);
  const editor = control ?? own;
  return (
    <div className="flex flex-col gap-1">
      <MarkdownEditor
        ref={editor}
        variant="compact"
        takeFocus={false}
        initialText={initialText}
        onChange={onChange}
        onSubmit={onSubmit}
        label={t('notes.bodyLabel')}
        placeholder={t('notes.bodyPlaceholder')}
        taskLabel={t('editor.task')}
        linkHint={t('editor.linkHint')}
        onOpenLink={(url) => void openWebLink(url)}
      />
      <EditorToolbar editor={editor} size="sm" className="-ml-1" />
    </div>
  );
}
