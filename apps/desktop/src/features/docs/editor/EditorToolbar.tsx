import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { COMMANDS, type CommandId } from './commands';
import type { EditorControl } from './MarkdownEditor';
import { useRovingFocus } from './roving';

/** The tools shown when the owner does not choose. */
const DEFAULT_TOOLS: readonly CommandId[] = ['bold', 'italic', 'link', 'bullet', 'ordered', 'task'];

interface EditorToolbarProps {
  /** The editor the buttons act on (its `ref`). */
  editor: RefObject<EditorControl | null>;
  /** `sm` for a note card, `md` for a doc window. */
  size?: 'sm' | 'md';
  /** Which commands, in order (from `commands.ts`). */
  tools?: readonly CommandId[];
  className?: string;
}

/**
 * Formatting buttons for a markdown editor (D-070, D-099), from the shared command list. A toolbar in the ARIA
 * sense: one Tab stop, arrow keys move between the buttons. A press keeps the editor's selection
 * (the button never takes the focus from it) and the text keeps the focus afterwards.
 */
export function EditorToolbar({
  editor,
  size = 'md',
  tools = DEFAULT_TOOLS,
  className = '',
}: EditorToolbarProps) {
  const { t } = useTranslation();
  const shown = tools.map((id) => COMMANDS[id]);
  const roving = useRovingFocus(shown.length);

  const box = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  return (
    <div
      role="toolbar"
      aria-label={t('editor.toolbar.label')}
      onKeyDown={roving.onKeyDown}
      className={`flex items-center gap-0.5 ${className}`}
    >
      {shown.map((tool, index) => {
        const name = t(`editor.command.${tool.id}`);
        return (
          <button
            key={tool.id}
            {...roving.props(index)}
            type="button"
            aria-label={name}
            aria-keyshortcuts={tool.aria}
            title={tool.keys ? `${name} (${tool.keys})` : name}
            // A mouse press must not move the focus out of the text, or the selection is lost.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              roving.select(index);
              editor.current?.run(tool.run);
            }}
            className={`text-ink-2 hover:text-ink hover:bg-sunken grid shrink-0 place-items-center rounded-md transition-colors ${box}`}
          >
            <Icon name={tool.icon} size={size === 'sm' ? 'sm' : 'md'} />
          </button>
        );
      })}
    </div>
  );
}
