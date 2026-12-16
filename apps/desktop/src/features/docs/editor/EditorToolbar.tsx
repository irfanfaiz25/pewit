import type { Command } from '@codemirror/view';
import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import {
  bulletList,
  makeLink,
  orderedList,
  taskList,
  toggleBold,
  toggleItalic,
} from './formatting';
import type { EditorControl } from './MarkdownEditor';

interface Tool {
  id: 'bold' | 'italic' | 'link' | 'bullet' | 'ordered' | 'task';
  icon: IconName;
  command: Command;
  /** Shown in the tooltip, and given to screen readers as `aria-keyshortcuts`. */
  keys: string;
  aria: string;
}

/** The same commands as the keys in `formattingKeymap`; keep the two in step. */
const TOOLS: readonly Tool[] = [
  { id: 'bold', icon: 'bold', command: toggleBold, keys: '⌘B', aria: 'Meta+B' },
  { id: 'italic', icon: 'italic', command: toggleItalic, keys: '⌘I', aria: 'Meta+I' },
  { id: 'link', icon: 'link', command: makeLink, keys: '⌘K', aria: 'Meta+K' },
  { id: 'bullet', icon: 'list', command: bulletList, keys: '⌘⇧8', aria: 'Meta+Shift+8' },
  { id: 'ordered', icon: 'listOrdered', command: orderedList, keys: '⌘⇧7', aria: 'Meta+Shift+7' },
  { id: 'task', icon: 'listChecks', command: taskList, keys: '⌘⇧9', aria: 'Meta+Shift+9' },
];

interface EditorToolbarProps {
  /** The editor the buttons act on (its `ref`). */
  editor: RefObject<EditorControl | null>;
  /** `sm` for a note card, `md` for a doc window. */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Bold, italic, link and the three lists for a markdown editor (D-070). A toolbar in the ARIA
 * sense: one Tab stop, arrow keys move between the buttons. A press keeps the editor's selection
 * (the button never takes the focus from it) and the text keeps the focus afterwards.
 */
export function EditorToolbar({ editor, size = 'md', className = '' }: EditorToolbarProps) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (event: KeyboardEvent) => {
    const last = TOOLS.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? current === last
          ? 0
          : current + 1
        : event.key === 'ArrowLeft'
          ? current === 0
            ? last
            : current - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setCurrent(next);
    buttons.current[next]?.focus();
  };

  const box = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  return (
    <div
      role="toolbar"
      aria-label={t('editor.toolbar.label')}
      onKeyDown={move}
      className={`flex items-center gap-0.5 ${className}`}
    >
      {TOOLS.map((tool, index) => {
        const name = t(`editor.toolbar.${tool.id}`);
        return (
          <button
            key={tool.id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            tabIndex={index === current ? 0 : -1}
            aria-label={name}
            aria-keyshortcuts={tool.aria}
            title={`${name} (${tool.keys})`}
            // A mouse press must not move the focus out of the text, or the selection is lost.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setCurrent(index);
              editor.current?.run(tool.command);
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
