import { useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { COMMANDS, type CommandId, type EditorCommand } from './commands';
import { insertTable } from './formatting';
import type { EditorControl } from './MarkdownEditor';
import { useRovingFocus } from './roving';
import { TablePicker } from './TablePicker';

/** `style` is the text style menu (text, headings); the rest are commands. */
export type ToolId = CommandId | 'style';

/** The groups of the toolbar, in order; when space runs out, groups fold into "More" from the end. */
export const TOOL_GROUPS: readonly (readonly ToolId[])[] = [
  ['style'],
  ['bold', 'italic', 'strike', 'code'],
  ['link'],
  ['bullet', 'ordered', 'task'],
  ['quote', 'codeBlock', 'divider'],
  ['table'],
];

/** Those of a note, which can hold secrets (D-200). */
export const NOTE_TOOL_GROUPS: readonly (readonly ToolId[])[] = TOOL_GROUPS.map((group) =>
  group[0] === 'link' ? ['link', 'secret'] : group,
);

const STYLES: readonly CommandId[] = ['text', 'h1', 'h2', 'h3'];
/** Groups that always show, whatever the width: the text style. */
const ALWAYS = 1;
const GAP = 2;
const SEPARATOR = 9;

/** How many groups fit in `width`, given the size of one button. */
export function groupsThatFit(
  groups: readonly (readonly ToolId[])[],
  width: number,
  box: number,
): number {
  const groupWidth = (group: readonly ToolId[]) => group.length * (box + GAP);
  for (let count = groups.length; count > ALWAYS; count -= 1) {
    const shown = groups.slice(0, count);
    const more = count < groups.length ? SEPARATOR + box : 0;
    const needed =
      shown.reduce((sum, group) => sum + groupWidth(group), 0) +
      (shown.length - 1) * SEPARATOR +
      more;
    if (needed <= width) return count;
  }
  return Math.min(ALWAYS, groups.length);
}

interface EditorToolbarProps {
  /** The editor the buttons act on (its `ref`). */
  editor: RefObject<EditorControl | null>;
  /** `sm` for a note card, `md` for a doc window. */
  size?: 'sm' | 'md';
  /** Which groups of tools, in order. */
  groups?: readonly (readonly ToolId[])[];
  className?: string;
}

/**
 * The formatting toolbar of a markdown editor (D-070, D-099), from the shared command list: a text
 * style menu, inline styles, link, lists, blocks and table. Buttons show as pressed where the cursor
 * is. When the editor is narrow the last groups fold into a "More" menu. A toolbar in the ARIA
 * sense: one Tab stop, arrow keys move between the buttons. A press keeps the editor's selection
 * and the text keeps the focus afterwards.
 */
export function EditorToolbar({
  editor,
  size = 'md',
  groups = TOOL_GROUPS,
  className = '',
}: EditorToolbarProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const box = size === 'sm' ? 24 : 28;

  // Pressed states follow the cursor: re-render (at most once a frame) after each editor update.
  useEffect(() => {
    const control = editor.current;
    if (!control) return;
    let frame = 0;
    const stop = control.subscribe(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [editor]);

  // The room there is, to fold groups that do not fit.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const style = getComputedStyle(element);
      const padding = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      setWidth(element.clientWidth - padding);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const count = width === null || width <= 0 ? groups.length : groupsThatFit(groups, width, box);
  const shown = groups.slice(0, count);
  const folded = groups.slice(count);
  const stops = shown.reduce((sum, group) => sum + group.length, 0) + (folded.length ? 1 : 0);
  const roving = useRovingFocus(stops);
  const state = editor.current?.state() ?? null;
  const isOn = (command: EditorCommand) => (state && command.isActive?.(state)) || false;
  const run = (command: EditorCommand) => editor.current?.run(command.run);
  const name = (id: CommandId) => t(`editor.command.${id}`);
  // The Table button asks for a size first (15D); the "More" menu inserts the default size.
  const [picker, setPicker] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const openPicker = (button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    setPicker({ left: box.left, top: box.top, bottom: box.bottom });
  };
  const pickTable = (rows: number, cols: number) => {
    setPicker(null);
    editor.current?.run((view) => {
      view.dispatch(insertTable(view.state, rows - 1, cols));
      return true;
    });
  };

  const asItem = (id: CommandId, separatorBefore = false): DropdownItem => {
    const command = COMMANDS[id];
    return {
      key: id,
      label: name(id),
      hint: command.keys,
      keyshortcuts: command.aria,
      separatorBefore,
      onSelect: () => run(command),
    };
  };

  const triggerClass =
    'text-ink-2 hover:text-ink hover:bg-sunken aria-expanded:bg-sunken grid shrink-0 place-items-center rounded-md transition-colors';
  const buttonClass = `${triggerClass} aria-pressed:bg-sunken aria-pressed:text-ink`;
  const iconSize = size === 'sm' ? 'sm' : 'md';
  const boxClass = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  const separator = (
    <span role="separator" aria-orientation="vertical" className="bg-line mx-1 h-4 w-px" />
  );

  // The arrow-key position of the first button of each group.
  const firsts = shown.map((_, groupIndex) =>
    shown.slice(0, groupIndex).reduce((sum, group) => sum + group.length, 0),
  );
  const content = shown.map((group, groupIndex) => (
    <div key={group.join('-')} role="none" className="flex items-center gap-0.5">
      {groupIndex > 0 && separator}
      {group.map((id, inGroup) => {
        const index = (firsts[groupIndex] ?? 0) + inGroup;
        const focus = roving.props(index);
        if (id === 'style') {
          const current = STYLES.find((style) => isOn(COMMANDS[style])) ?? 'text';
          return (
            <DropdownMenu
              key="style"
              label={t('editor.floating.style')}
              title={`${t('editor.floating.style')}: ${name(current)}`}
              align="start"
              buttonRef={focus.ref}
              tabIndex={focus.tabIndex}
              onFocus={focus.onFocus}
              items={STYLES.map((style) => ({ ...asItem(style), checked: style === current }))}
              className={`${triggerClass} ${boxClass}`}
            >
              <Icon name={COMMANDS[current].icon} size={iconSize} />
            </DropdownMenu>
          );
        }
        const command = COMMANDS[id];
        const label = name(id);
        const isTable = id === 'table';
        return (
          <button
            key={id}
            {...focus}
            type="button"
            aria-label={label}
            aria-pressed={isTable ? undefined : isOn(command)}
            aria-expanded={isTable ? picker !== null : undefined}
            aria-keyshortcuts={command.aria}
            title={command.keys ? `${label} (${command.keys})` : label}
            // A mouse press must not move the focus out of the text, or the selection is lost.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              roving.select(index);
              if (isTable) openPicker(event.currentTarget);
              else run(command);
            }}
            className={`${buttonClass} ${boxClass}`}
          >
            <Icon name={command.icon} size={iconSize} />
          </button>
        );
      })}
    </div>
  ));

  const moreFocus = roving.props(stops - 1);
  return (
    <div
      ref={root}
      role="toolbar"
      aria-label={t('editor.toolbar.label')}
      onKeyDown={(event) => {
        // Keys inside an open menu (drawn elsewhere in the page) are the menu's own.
        if (!event.currentTarget.contains(event.target as Node)) return;
        roving.onKeyDown(event);
      }}
      className={`flex min-w-0 items-center ${className}`}
    >
      {content}
      {picker && (
        <TablePicker
          anchor={picker}
          onPick={pickTable}
          onClose={() => {
            setPicker(null);
            editor.current?.focus();
          }}
        />
      )}
      {folded.length > 0 && (
        <div role="none" className="flex items-center">
          {separator}
          <DropdownMenu
            label={t('editor.toolbar.more')}
            title={t('editor.toolbar.more')}
            buttonRef={moreFocus.ref}
            tabIndex={moreFocus.tabIndex}
            onFocus={moreFocus.onFocus}
            items={folded.flatMap((group) =>
              group.flatMap((id, index) =>
                id === 'style' ? STYLES.map((style) => asItem(style)) : [asItem(id, index === 0)],
              ),
            )}
            className={`${triggerClass} ${boxClass}`}
          >
            <Icon name="more" size={iconSize} />
          </DropdownMenu>
        </div>
      )}
    </div>
  );
}
