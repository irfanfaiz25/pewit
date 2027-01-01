import type { EditorView, ViewUpdate } from '@codemirror/view';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { useOverlay } from '@/lib/overlays';
import { useReducedMotion } from '@/lib/motion';
import { COMMANDS } from './commands';
import { canMakeSecret } from './secretCommand';
import { insertTable } from './formatting';
import { TablePicker } from './TablePicker';
import { countSlashUse, mostUsedFirst, slashUses } from './slashUses';
import {
  filterSlash,
  SECRET_ITEM,
  SLASH_ITEMS,
  slashQuery,
  slashStart,
  type SlashItem,
} from './slash';

interface SlashMenuProps {
  view: EditorView;
  subscribe: (listener: (update: ViewUpdate) => void) => () => void;
}

const EDGE = 8;
const GAP = 4;

/** Under the `/`, or over it when there is no room below; inside the window. */
function placeMenu(caret: { left: number; top: number; bottom: number }, menu: HTMLElement) {
  const height = menu.offsetHeight;
  const below = caret.bottom + GAP;
  const top =
    below + height <= window.innerHeight - EDGE ? below : Math.max(EDGE, caret.top - GAP - height);
  const left = Math.max(EDGE, Math.min(caret.left, window.innerWidth - EDGE - menu.offsetWidth));
  return { left, top };
}

/** Where the cursor is on screen, or the editor's top left when it cannot be measured. */
function caretBox(view: EditorView) {
  const head = view.state.selection.main.head;
  const caret = view.coordsAtPos(head, 1);
  if (caret) return { left: caret.left, top: caret.top, bottom: caret.bottom };
  const box = view.contentDOM.getBoundingClientRect();
  return { left: box.left, top: box.top, bottom: box.top };
}

/**
 * The `/` menu (15C, D-099): typing `/` at the start of a line or after a space lists the blocks
 * (text, headings, lists, quote, code block, divider, table) near the cursor. Typing filters it, in
 * English or Indonesian; arrows and Enter (or Tab) pick; Esc, a space or moving away closes it and
 * leaves the `/` as typed. The text keeps the focus: the list is an ARIA listbox the text controls.
 * Table opens the size picker at the cursor (15D) instead of inserting a fixed size.
 */
export function SlashMenu({ view, subscribe }: SlashMenuProps) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const listId = useId();
  const [start, setStart] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [picker, setPicker] = useState<{ left: number; top: number; bottom: number } | null>(null);
  // The order of this opening: it does not change under the person's hand.
  const [order, setOrder] = useState<readonly SlashItem[]>(SLASH_ITEMS);
  const list = useRef<HTMLDivElement>(null);
  useOverlay(start !== null);
  const labelOf = useCallback((id: SlashItem['id']) => t(`editor.command.${id}`), [t]);
  const every = canMakeSecret(view.state) ? [...SLASH_ITEMS, SECRET_ITEM] : SLASH_ITEMS;
  const items = start === null ? [] : filterSlash(query ? every : order, query, labelOf);
  // The latest values, for the editor's listeners, which are made once.
  const live = useRef({ start, items, active });
  useLayoutEffect(() => {
    live.current = { start, items, active };
  });

  const close = useCallback(() => {
    setStart(null);
    setQuery('');
    setActive(0);
    setPlace(null);
  }, []);

  useEffect(
    () =>
      subscribe((update) => {
        const current = live.current.start;
        if (current === null) {
          const typed = update.transactions.some((tr) => tr.isUserEvent('input.type'));
          if (!update.docChanged || !typed || update.view.composing) return;
          const at = slashStart(update.state);
          if (at === null) return;
          const all = canMakeSecret(update.state) ? [...SLASH_ITEMS, SECRET_ITEM] : SLASH_ITEMS;
          setOrder(mostUsedFirst(all, slashUses()));
          setStart(at);
          setQuery('');
          setActive(0);
          return;
        }
        const moved = update.docChanged ? update.changes.mapPos(current, 1) : current;
        const next = slashQuery(update.state, moved);
        if (next === null) {
          close();
          return;
        }
        if (moved !== current) setStart(moved);
        setQuery(next);
        setActive(0);
      }),
    [subscribe, close],
  );

  const pick = useCallback(
    (item: SlashItem) => {
      const at = live.current.start;
      if (at === null) return;
      const head = view.state.selection.main.head;
      close();
      countSlashUse(item.id);
      // The `/` and what was typed after it go; then the block is made on that line.
      view.dispatch({ changes: { from: at, to: head }, selection: { anchor: at } });
      if (item.id === 'table') {
        setPicker(caretBox(view));
        return;
      }
      COMMANDS[item.id].run(view);
      view.focus();
    },
    [view, close],
  );

  // Keys while open, before the editor's own keymap.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { start: at, items: shown, active: index } = live.current;
      if (at === null) return;
      const stop = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (event.key === 'Escape') {
        stop();
        close();
      } else if (event.key === 'ArrowDown' && shown.length) {
        stop();
        setActive((index + 1) % shown.length);
      } else if (event.key === 'ArrowUp' && shown.length) {
        stop();
        setActive((index - 1 + shown.length) % shown.length);
      } else if ((event.key === 'Enter' || event.key === 'Tab') && shown.length) {
        const item = shown[index];
        if (!item) return;
        stop();
        pick(item);
      } else if (event.key === 'Enter') {
        close();
      }
    };
    const onBlur = () => window.setTimeout(close, 0);
    view.dom.addEventListener('keydown', onKeyDown, true);
    view.contentDOM.addEventListener('blur', onBlur);
    window.addEventListener('blur', close);
    return () => {
      view.dom.removeEventListener('keydown', onKeyDown, true);
      view.contentDOM.removeEventListener('blur', onBlur);
      window.removeEventListener('blur', close);
    };
  }, [view, close, pick]);

  // The text controls the list (ARIA combobox); these attributes are not the editor's own.
  const open = start !== null;
  const activeId = open && items[active] ? `${listId}-${items[active].id}` : null;
  useEffect(() => {
    const content = view.contentDOM;
    if (!open) return;
    content.setAttribute('aria-controls', listId);
    content.setAttribute('aria-expanded', 'true');
    content.setAttribute('aria-autocomplete', 'list');
    return () => {
      content.removeAttribute('aria-controls');
      content.removeAttribute('aria-expanded');
      content.removeAttribute('aria-autocomplete');
      content.removeAttribute('aria-activedescendant');
    };
  }, [open, view, listId]);
  useEffect(() => {
    if (activeId) view.contentDOM.setAttribute('aria-activedescendant', activeId);
    else view.contentDOM.removeAttribute('aria-activedescendant');
    document.getElementById(activeId ?? '')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, view]);

  useLayoutEffect(() => {
    const element = list.current;
    if (start === null || !element) return;
    const caret = view.coordsAtPos(start, 1);
    const next = caret ? placeMenu(caret, element) : null;
    setPlace((old) =>
      old === next || (old && next && old.left === next.left && old.top === next.top) ? old : next,
    );
  }, [start, query, items.length, view]);

  if (picker) {
    return (
      <TablePicker
        anchor={picker}
        onPick={(rows, cols) => {
          setPicker(null);
          view.dispatch(insertTable(view.state, rows - 1, cols));
          view.focus();
        }}
        onClose={() => {
          setPicker(null);
          view.focus();
        }}
      />
    );
  }
  if (!open) return null;

  return createPortal(
    <div
      ref={list}
      id={listId}
      role="listbox"
      aria-label={t('editor.slash.label')}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
      }}
      className={`bg-raised text-ink border-line fixed z-50 flex max-h-[280px] w-[240px] flex-col overflow-y-auto rounded-lg border p-1 shadow-lg ${
        reduced ? '' : 'float-in'
      }`}
    >
      {items.length === 0 && (
        <div
          role="option"
          aria-selected={false}
          aria-disabled
          className="text-ink-3 px-2.5 py-1.5 text-[13px]"
        >
          {t('editor.slash.empty')}
        </div>
      )}
      {items.map((item, index) => {
        const command = COMMANDS[item.id];
        return (
          // Options are chosen with the keys of the text (`aria-activedescendant`); the click is
          // for the mouse, so they take no focus and no keys of their own.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
          <div
            key={item.id}
            id={`${listId}-${item.id}`}
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick(item)}
            className="aria-selected:bg-sunken flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px]"
          >
            <Icon name={command.icon} className="text-ink-2 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{labelOf(item.id)}</span>
            {command.keys && (
              <span className="text-ink-3 font-mono text-[11px]">{command.keys}</span>
            )}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
