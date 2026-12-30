import type { EditorView, ViewUpdate } from '@codemirror/view';
import { useCallback, useEffect, useRef, useState, type PointerEvent as Press } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { turnInto, type BlockKind } from './blockKinds';
import { blockAt, copyBlock, moveBlock, removeBlock, spanOf, type Block } from './blockMove';
import { ITEM, widthOf } from './lines';

/** The kinds a block can be turned into, in the order of the menus. Their names are `editor.command.<id>`. */
export const KINDS: readonly BlockKind[] = [
  'text',
  'h1',
  'h2',
  'h3',
  'bullet',
  'ordered',
  'task',
  'quote',
  'codeBlock',
];

const SIZE = 20;
/** The space beside the text column, where the handle stands. */
const MARGIN = 24;
/** A press that moves less than this is a click. */
const SLACK = 4;
/** Dragging this near the edge of the text scrolls it. */
const EDGE = 32;

interface BlockHandleProps {
  view: EditorView;
  subscribe: (listener: (update: ViewUpdate) => void) => () => void;
}

interface Drop {
  /** The line the block goes before, and the indent it gets there. */
  target: number;
  indent: number;
  top: number;
}

/** The block at a height on screen; in the space between two, the one above. */
function blockAtHeight(view: EditorView, y: number): Block | null {
  const { doc } = view.state;
  let line = doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from);
  while (line.number > 1 && !line.text.trim()) line = doc.line(line.number - 1);
  return blockAt(view.state, line.from);
}

/** Where a block let go at this height lands. */
function dropAt(view: EditorView, y: number): Drop | null {
  const block = blockAtHeight(view, y);
  if (!block) return null;
  const { from, to } = spanOf(view.state, block);
  const top = view.documentTop + view.lineBlockAt(from).top;
  const bottom = view.documentTop + view.lineBlockAt(to).bottom;
  const under = y > (top + bottom) / 2;
  const { text } = view.state.doc.line(block.from + 1);
  return {
    target: under ? block.to + 1 : block.from,
    indent: ITEM.test(text) ? widthOf(text) : 0,
    top: under ? bottom : top,
  };
}

/**
 * The handle beside a block of a doc (21C): drag it to move the block, click it to turn the block into another kind, to copy it or
 * to delete it. It is for the mouse; the same is done with ⌥⇧↑ and ⌥⇧↓, the toolbar and the `/` menu.
 */
export function BlockHandle({ view, subscribe }: BlockHandleProps) {
  const { t } = useTranslation();
  const [at, setAt] = useState<{ block: Block; top: number; left: number } | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; moved: boolean; drop: Drop | null } | null>(null);
  const stop = useRef<(() => void) | null>(null);

  const busy = useCallback(
    () => Boolean(drag.current ?? root.current?.querySelector('[aria-expanded="true"]')),
    [],
  );

  useEffect(() => {
    const { scrollDOM } = view;
    const onMove = (event: MouseEvent) => {
      if (busy() || event.buttons) return;
      const block = view.state.readOnly ? null : blockAtHeight(view, event.clientY);
      if (!block) {
        setAt(null);
        return;
      }
      const { from } = spanOf(view.state, block);
      const line = view.lineBlockAt(from);
      const caret = view.coordsAtPos(from, 1);
      const middle = caret
        ? (caret.top + caret.bottom) / 2
        : view.documentTop + (line.top + line.bottom) / 2;
      const text = view.contentDOM.getBoundingClientRect();
      const left = text.left + Math.max(0, (text.width - 720) / 2) + (MARGIN - SIZE) / 2;
      const top = middle - SIZE / 2;
      setAt((old) =>
        old &&
        old.top === top &&
        old.left === left &&
        old.block.from === block.from &&
        old.block.to === block.to
          ? old
          : { block, top, left },
      );
    };
    const onLeave = (event: MouseEvent) => {
      if (!busy() && !root.current?.contains(event.relatedTarget as Node | null)) setAt(null);
    };
    const onScroll = () => {
      if (!busy()) setAt(null);
    };
    scrollDOM.addEventListener('mousemove', onMove);
    scrollDOM.addEventListener('mouseleave', onLeave);
    scrollDOM.addEventListener('scroll', onScroll);
    // The block may be another one after a change.
    const unsubscribe = subscribe((update) => {
      if (!update.docChanged) return;
      stop.current?.();
      setAt(null);
    });
    return () => {
      scrollDOM.removeEventListener('mousemove', onMove);
      scrollDOM.removeEventListener('mouseleave', onLeave);
      scrollDOM.removeEventListener('scroll', onScroll);
      unsubscribe();
      stop.current?.();
    };
  }, [view, subscribe, busy]);

  if (!at) return null;
  const { block } = at;

  const press = (event: Press) => {
    if (event.button !== 0 || busy()) return;
    const now = { y: event.clientY, moved: false, drop: null as Drop | null };
    drag.current = now;
    const onMove = (move: PointerEvent) => {
      if (Math.abs(move.clientY - now.y) > SLACK) now.moved = true;
      if (!now.moved) return;
      const area = view.scrollDOM.getBoundingClientRect();
      if (move.clientY < area.top + EDGE) view.scrollDOM.scrollTop -= EDGE / 2;
      if (move.clientY > area.bottom - EDGE) view.scrollDOM.scrollTop += EDGE / 2;
      now.drop = dropAt(view, move.clientY);
      setDrop(now.drop);
    };
    const end = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', end);
      document.removeEventListener('keydown', onKey, true);
      stop.current = null;
      setDrop(null);
      // The click of this press comes right after it, and has to know that it was a drag.
      window.setTimeout(() => {
        if (drag.current === now) drag.current = null;
      }, 0);
    };
    const onUp = () => {
      end();
      if (!now.moved) return;
      const spec =
        now.drop && moveBlock(view.state, block, now.drop.target, { indent: now.drop.indent });
      setAt(null);
      if (spec) view.dispatch(spec);
      view.focus();
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      end();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', end);
    document.addEventListener('keydown', onKey, true);
    stop.current = end;
  };

  const act = (work: () => void) => () => {
    setAt(null);
    work();
    view.focus();
  };
  const turn = (kind: BlockKind) => () => {
    const spec = turnInto(view.state, kind, { range: spanOf(view.state, block), toggle: false });
    view.dispatch({ ...spec, userEvent: 'input', scrollIntoView: true });
  };

  return createPortal(
    <>
      <div
        ref={root}
        role="presentation"
        className="fixed z-40"
        style={{ top: at.top, left: at.left }}
        onPointerDownCapture={press}
        onClickCapture={(event) => {
          if (drag.current?.moved) event.stopPropagation();
        }}
        onMouseLeave={(event) => {
          const to = event.relatedTarget;
          if (!busy() && !(to instanceof Node && view.scrollDOM.contains(to))) setAt(null);
        }}
      >
        <DropdownMenu
          label={t('editor.block.label')}
          title={t('editor.block.label')}
          align="start"
          tabIndex={-1}
          className="text-ink-2 hover:text-ink hover:bg-sunken grid h-5 w-5 cursor-grab touch-none place-items-center rounded-md"
          items={[
            {
              key: 'turn',
              label: t('editor.block.turn'),
              items: KINDS.map((kind) => ({
                key: kind,
                label: t(`editor.command.${kind}`),
                onSelect: act(turn(kind)),
              })),
            },
            {
              key: 'copy',
              label: t('editor.block.copy'),
              onSelect: act(() => view.dispatch(copyBlock(view.state, block))),
            },
            {
              key: 'remove',
              label: t('editor.block.remove'),
              separatorBefore: true,
              onSelect: act(() => view.dispatch(removeBlock(view.state, block))),
            },
          ]}
        >
          <Icon name="grip" size="sm" />
        </DropdownMenu>
      </div>
      {drop && (
        <div
          aria-hidden="true"
          data-testid="drop-line"
          className="bg-clay pointer-events-none fixed z-40 h-0.5 rounded-full"
          style={{
            top: drop.top - 1,
            left: at.left + SIZE + 2,
            width: Math.min(720, view.contentDOM.clientWidth) - MARGIN * 2,
          }}
        />
      )}
    </>,
    document.body,
  );
}
