import { useRef, type CSSProperties, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { openWebLink } from '@/lib/openLink';
import { Icon } from '@/components/ui/Icon';
import { EditorToolbar, NOTE_TOOL_GROUPS } from '@/features/docs/editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from '@/features/docs/editor/MarkdownEditor';

import { useSecretEditor, type SecretOwner } from './secrets/useSecretEditor';

export interface NoteBodyEditorProps {
  initialText: string;
  onChange: (text: string) => void;
  /** The name of the text and what stands in it while it is empty; those of a note unless given. */
  label?: string;
  placeholder?: string;
  /** Cmd+Enter: saves the note. */
  onSubmit: () => void;
  /** Lets the note read the selection (for Make tasks). */
  control?: RefObject<EditorControl | null>;
  /** A taller writing area, for a long note. */
  roomy?: boolean;
  onToggleRoomy?: () => void;
  /** Lets the text hold secrets (D-200): that of a note, not that of a todo. */
  secrets?: SecretOwner;
}

/**
 * The body of a note being edited, or the note of an open todo (D-070, D-198): the docs' live-preview Markdown editor in its compact
 * look, with the formatting toolbar under it. Loaded on first use (`React.lazy`), so the editor
 * code is not in the panel's start-up bundle.
 */
export default function NoteBodyEditor({
  initialText,
  onChange,
  label,
  placeholder,
  onSubmit,
  control,
  roomy = false,
  onToggleRoomy,
  secrets,
}: NoteBodyEditorProps) {
  const { t } = useTranslation();
  const own = useRef<EditorControl>(null);
  const editor = control ?? own;
  const { extension, field } = useSecretEditor(secrets, editor);
  return (
    <div
      className="flex flex-col gap-1"
      style={roomy ? ({ '--note-min': '45vh', '--note-max': '65vh' } as CSSProperties) : undefined}
    >
      <MarkdownEditor
        ref={editor}
        extension={extension}
        variant="compact"
        takeFocus={false}
        initialText={initialText}
        onChange={onChange}
        onSubmit={onSubmit}
        label={label ?? t('notes.bodyLabel')}
        placeholder={placeholder ?? t('notes.bodyPlaceholder')}
        taskLabel={t('editor.task')}
        linkHint={t('editor.linkHint')}
        onOpenLink={(url) => void openWebLink(url)}
      />
      {field}
      <div className="flex min-w-0 items-center justify-between gap-1">
        <EditorToolbar
          editor={editor}
          size="sm"
          groups={secrets ? NOTE_TOOL_GROUPS : undefined}
          className="-ml-1 flex-1"
        />
        {onToggleRoomy && (
          <button
            type="button"
            onClick={onToggleRoomy}
            aria-pressed={roomy}
            aria-label={t(roomy ? 'notes.roomyOff' : 'notes.roomyOn')}
            title={t(roomy ? 'notes.roomyOff' : 'notes.roomyOn')}
            className="text-ink-2 hover:text-ink hover:bg-sunken grid h-6 w-6 shrink-0 place-items-center rounded-md transition-colors"
          >
            <Icon name={roomy ? 'collapse' : 'expand'} size="sm" />
          </button>
        )}
      </div>
    </div>
  );
}
