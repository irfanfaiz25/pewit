import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useOverlay } from '@/lib/overlays';
import { useReducedMotion } from '@/lib/motion';
import { useRovingFocus } from './roving';
import type { Align } from './tableGrid';
import {
  addColumn,
  addRow,
  alignColumn,
  cellAt,
  deleteColumn,
  deleteRow,
  deleteTable,
  tableAt,
} from './tables';

const EDGE = 8;
const GAP = 6;

interface TableAction {
  key: string;
  icon: IconName;
  edit: (state: EditorState) => TransactionSpec | null;
  /** The column alignment this button sets, so it shows pressed when the column has it. */
  align?: Align;
}

/** The bar's buttons in order; `null` is a separator. */
const ACTIONS: readonly (TableAction | null)[] = [
  { key: 'rowAbove', icon: 'rowAbove', edit: (state) => addRow(state, false) },
  { key: 'rowBelow', icon: 'rowBelow', edit: (state) => addRow(state, true) },
  { key: 'colLeft', icon: 'colLeft', edit: (state) => addColumn(state, false) },
  { key: 'colRight', icon: 'colRight', edit: (state) => addColumn(state, true) },
  null,
  {
    key: 'alignLeft',
    icon: 'alignLeft',
    edit: (state) => alignColumn(state, 'left'),
    align: 'left',
  },
  {
    key: 'alignCenter',
    icon: 'alignCenter',
    edit: (state) => alignColumn(state, 'center'),
    align: 'center',
  },
  {
    key: 'alignRight',
    icon: 'alignRight',
    edit: (state) => alignColumn(state, 'right'),
    align: 'right',
  },
  null,
  { key: 'rowDelete', icon: 'rowDelete', edit: deleteRow },
  { key: 'colDelete', icon: 'colDelete', edit: deleteColumn },
  { key: 'delete', icon: 'trash', edit: deleteTable },
];
const BUTTONS = ACTIONS.filter((action): action is TableAction => action !== null);

/** Above the table's first line; below the cursor line when the top is out of view. */
function placeBar(view: EditorView, tableFrom: number, element: HTMLElement) {
  const top = view.coordsAtPos(tableFrom, 1);
  const caret = view.coordsAtPos(view.state.selection.main.head, 1);
  if (!top || !caret) return null;
  const frame = view.scrollDOM.getBoundingClientRect();
  const height = element.offsetHeight;
  const above = top.top - GAP - height;
  const y = above >= Math.max(EDGE, frame.top) ? above : caret.bottom + GAP;
  return {
    left: Math.max(EDGE, Math.min(top.left, window.innerWidth - EDGE - element.offsetWidth)),
    top: Math.max(EDGE, Math.min(y, window.innerHeight - EDGE - height)),
  };
}

interface TableBarProps {
  view: EditorView;
  /** Calls back with every editor update; returns the unsubscribe. */
  subscribe: (listener: (update: ViewUpdate) => void) => () => void;
}

/**
 * The bar over a table (15D, D-099): add a row above or below, a column left or right, align the
 * column, delete the row, the column or the table. It shows while the cursor is in a table and the
 * editor has the focus, sits above the table (below the cursor line when there is no room), and
 * keeps the focus in the text; `⌥F10` moves the focus into it, Esc gives it back.
 */
export function TableBar({ view, subscribe }: TableBarProps) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [tick, bump] = useReducer((count: number) => count + 1, 0);
  const bar = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);

  const inBar = () => Boolean(bar.current?.contains(document.activeElement));
  const sync = useCallback(() => {
    const focused = view.root.activeElement === view.contentDOM || inBar();
    setOpen(focused && tableAt(view.state) !== null);
    bump();
  }, [view]);

  useEffect(
    () =>
      subscribe((update) => {
        if (update.selectionSet || update.focusChanged || update.docChanged) sync();
      }),
    [subscribe, sync],
  );

  useEffect(() => {
    const content = view.contentDOM;
    // Capture phase on the editor's outer element: before the editor's own keymap.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'F10' || !event.altKey || !tableAt(view.state)) return;
      event.preventDefault();
      event.stopPropagation();
      focusOnOpen.current = true;
      setOpen(true);
      bump();
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!inBar() && view.root.activeElement !== content) setOpen(false);
      }, 0);
    };
    const hide = () => setOpen(false);
    const onMove = () => bump();
    view.dom.addEventListener('keydown', onKeyDown, true);
    content.addEventListener('focusout', onFocusOut);
    window.addEventListener('blur', hide);
    view.scrollDOM.addEventListener('scroll', onMove);
    window.addEventListener('resize', onMove);
    return () => {
      view.dom.removeEventListener('keydown', onKeyDown, true);
      content.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('blur', hide);
      view.scrollDOM.removeEventListener('scroll', onMove);
      window.removeEventListener('resize', onMove);
    };
  }, [view]);

  useLayoutEffect(() => {
    const element = bar.current;
    const table = open ? tableAt(view.state) : null;
    if (!element || !table) return;
    const next = placeBar(view, table.from, element);
    setPlace((old) =>
      old === next || (old && next && old.left === next.left && old.top === next.top) ? old : next,
    );
  }, [open, tick, view]);

  const roving = useRovingFocus(BUTTONS.length);
  const { focusFirst } = roving;
  useEffect(() => {
    if (open && place && focusOnOpen.current) {
      focusOnOpen.current = false;
      focusFirst();
    }
  }, [open, place, focusFirst]);

  const table = open ? tableAt(view.state) : null;
  useOverlay(table !== null, bar);
  if (!table) return null;
  const column = table.align[cellAt(view.state, table).col] ?? null;

  const run = (action: TableAction) => {
    const spec = action.edit(view.state);
    if (spec) view.dispatch(view.state.update(spec, { userEvent: 'input.table' }));
    view.focus();
    sync();
  };

  const onBarKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      view.focus();
      return;
    }
    roving.onKeyDown(event);
  };

  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label={t('editor.table.bar')}
      onKeyDown={onBarKeyDown}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
      }}
      className={`bg-raised text-ink border-line fixed z-50 flex items-center gap-0.5 rounded-lg border p-1 shadow-lg ${
        reduced ? '' : 'float-in'
      }`}
    >
      {ACTIONS.map((action, position) => {
        if (!action) {
          return (
            <span
              key={`s${position}`}
              role="separator"
              aria-orientation="vertical"
              className="bg-line mx-0.5 h-4 w-px"
            />
          );
        }
        const label = t(`editor.table.${action.key}`);
        const pressed = action.align ? column === action.align : undefined;
        const props = roving.props(BUTTONS.indexOf(action));
        return (
          <button
            key={action.key}
            {...props}
            type="button"
            aria-label={label}
            aria-pressed={pressed}
            title={label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(action)}
            className="text-ink-2 hover:text-ink hover:bg-sunken aria-pressed:bg-sunken aria-pressed:text-ink grid h-7 w-7 shrink-0 place-items-center rounded-md"
          >
            <Icon name={action.icon} />
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
