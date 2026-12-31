import type { EditorView, ViewUpdate } from '@codemirror/view';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useOverlay } from '@/lib/overlays';
import { useReducedMotion } from '@/lib/motion';
import { KINDS } from './BlockHandle';
import { bubbleWanted, placeBubble } from './bubble';
import { COMMANDS, type CommandId, type EditorCommand } from './commands';
import { applyLink, linkAround, normalizeLink, removeLink } from './linkEdit';
import { canMakeSecret } from './secretCommand';
import { useRovingFocus } from './roving';

/** How long a selection must rest before the toolbar shows. */
export const SHOW_DELAY_MS = 150;

type Mode = 'tools' | 'kinds' | 'link';

const PLAIN_TOOLS: readonly CommandId[] = ['bold', 'italic', 'strike', 'code', 'link'];
const NOTE_TOOLS: readonly CommandId[] = [...PLAIN_TOOLS, 'secret'];

interface FloatingToolbarProps {
  view: EditorView;
  /** Calls back with every editor update; returns the unsubscribe. */
  subscribe: (listener: (update: ViewUpdate) => void) => () => void;
}

/**
 * The toolbar over a selection (15B, D-099): bold, italic, strikethrough, code, a link field in
 * place, a row of blocks to turn it into, and quote. It shows once a selection rests, never while
 * typing, composing or dragging, and keeps inside the editor and the window. The text keeps the
 * focus; `⌥F10` moves it into the bar, Esc gives it back; `⌘K` with a selection opens the link field.
 */
export function FloatingToolbar({ view, subscribe }: FloatingToolbarProps) {
  const { t } = useTranslation();
  const tools = canMakeSecret(view.state) ? NOTE_TOOLS : PLAIN_TOOLS;
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('tools');
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [tick, bump] = useReducer((count: number) => count + 1, 0);
  const bar = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const pointerDown = useRef(false);
  const applying = useRef(false);
  const focusOnOpen = useRef(false);
  const state = useRef({ open, mode });
  useLayoutEffect(() => {
    state.current = { open, mode };
  });

  const inBar = () => Boolean(bar.current?.contains(document.activeElement));
  const wanted = useCallback(
    () =>
      bubbleWanted(view.state, {
        focused: view.root.activeElement === view.contentDOM || inBar(),
        composing: view.composing,
        pointerDown: pointerDown.current,
      }),
    [view],
  );

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setMode('tools');
    setPlace(null);
    setInvalid(false);
  }, []);

  const schedule = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!wanted()) {
      if (!(state.current.mode === 'link' && inBar())) hide();
      return;
    }
    if (state.current.open) {
      bump();
      return;
    }
    timer.current = window.setTimeout(() => {
      if (wanted()) setOpen(true);
    }, SHOW_DELAY_MS);
  }, [wanted, hide]);

  // Editor updates: typing hides it; a selection that moves or rests shows or moves it.
  useEffect(
    () =>
      subscribe((update) => {
        if (update.docChanged && !applying.current) {
          hide();
          return;
        }
        if (update.selectionSet || update.focusChanged || update.docChanged) schedule();
      }),
    [subscribe, schedule, hide],
  );

  useEffect(() => {
    const content = view.contentDOM;
    const onPointerDown = () => {
      pointerDown.current = true;
    };
    const onPointerUp = () => {
      if (!pointerDown.current) return;
      pointerDown.current = false;
      schedule();
    };
    // On the editor's outer element, in the capture phase: before the editor's own keymap.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && state.current.open) {
        event.preventDefault();
        event.stopPropagation();
        hide();
      } else if (event.key === 'F10' && event.altKey) {
        if (!bubbleWanted(view.state, { focused: true, composing: false, pointerDown: false })) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        focusOnOpen.current = true;
        setOpen(true);
        bump();
      } else if (
        event.key.toLowerCase() === 'k' &&
        event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        !view.state.selection.main.empty
      ) {
        event.preventDefault();
        event.stopPropagation();
        setDraft(linkAround(view.state)?.url ?? '');
        setInvalid(false);
        setOpen(true);
        setMode('link');
      }
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!inBar() && view.root.activeElement !== content) hide();
      }, 0);
    };
    const onMove = () => {
      if (state.current.open) bump();
    };
    content.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    view.dom.addEventListener('keydown', onKeyDown, true);
    content.addEventListener('focusout', onFocusOut);
    window.addEventListener('blur', hide);
    view.scrollDOM.addEventListener('scroll', onMove);
    window.addEventListener('resize', onMove);
    return () => {
      window.clearTimeout(timer.current);
      content.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
      view.dom.removeEventListener('keydown', onKeyDown, true);
      content.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('blur', hide);
      view.scrollDOM.removeEventListener('scroll', onMove);
      window.removeEventListener('resize', onMove);
    };
  }, [view, schedule, hide]);

  // Place it once its size is known, and again after every move.
  useLayoutEffect(() => {
    const element = bar.current;
    if (!open || !element) return;
    const { from, to } = view.state.selection.main;
    const start = view.coordsAtPos(from, 1);
    const end = view.coordsAtPos(to, -1);
    if (!start || !end) {
      setPlace(null);
      return;
    }
    const next = placeBubble(
      start,
      end,
      { width: element.offsetWidth, height: element.offsetHeight },
      view.scrollDOM.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
    );
    setPlace((old) =>
      old && old.left === next.left && old.top === next.top
        ? old
        : { left: next.left, top: next.top },
    );
  }, [open, mode, tick, view]);

  const roving = useRovingFocus(mode === 'kinds' ? KINDS.length + 1 : tools.length + 2);
  const { focusFirst } = roving;
  useEffect(() => {
    if (open && place && focusOnOpen.current) {
      focusOnOpen.current = false;
      focusFirst();
    }
  }, [open, place, focusFirst]);

  useOverlay(open, bar);
  if (!open) return null;

  const run = (command: EditorCommand) => {
    applying.current = true;
    try {
      command.run(view);
    } finally {
      applying.current = false;
    }
    view.focus();
    bump();
  };

  const backToText = () => {
    setMode('tools');
    view.focus();
  };

  const onBarKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (mode === 'kinds') setMode('tools');
      else view.focus();
      return;
    }
    if (mode !== 'link') roving.onKeyDown(event);
  };

  const openLink = () => {
    setDraft(linkAround(view.state)?.url ?? '');
    setInvalid(false);
    setMode('link');
  };

  const saveLink = () => {
    const current = linkAround(view.state);
    if (!draft.trim()) {
      const spec = current ? removeLink(view.state) : null;
      applying.current = true;
      if (spec) view.dispatch(spec);
      applying.current = false;
      backToText();
      return;
    }
    const url = normalizeLink(draft);
    if (!url) {
      setInvalid(true);
      return;
    }
    applying.current = true;
    view.dispatch(applyLink(view.state, url));
    applying.current = false;
    backToText();
    bump();
  };

  const button = (
    index: number,
    key: string,
    icon: IconName,
    label: string,
    onClick: () => void,
    options: { pressed?: boolean; keys?: string; aria?: string; expanded?: boolean } = {},
  ) => (
    <button
      key={key}
      {...roving.props(index)}
      type="button"
      aria-label={label}
      aria-pressed={options.pressed}
      aria-expanded={options.expanded}
      aria-keyshortcuts={options.aria}
      title={options.keys ? `${label} (${options.keys})` : label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="text-ink-2 hover:text-ink hover:bg-sunken aria-pressed:bg-sunken aria-pressed:text-ink grid h-7 w-7 shrink-0 place-items-center rounded-md"
    >
      <Icon name={icon} />
    </button>
  );

  const command = (index: number, id: CommandId) => {
    const found = COMMANDS[id];
    return button(
      index,
      id,
      found.icon,
      t(`editor.command.${id}`),
      () => (id === 'link' ? openLink() : run(found)),
      { pressed: found.isActive?.(view.state) ?? false, keys: found.keys, aria: found.aria },
    );
  };

  const separator = (key: string) => (
    <span
      key={key}
      role="separator"
      aria-orientation="vertical"
      className="bg-line mx-0.5 h-4 w-px"
    />
  );

  const existingLink = mode === 'link' ? linkAround(view.state) : null;

  return createPortal(
    <div
      ref={bar}
      role={mode === 'link' ? 'group' : 'toolbar'}
      aria-label={t(mode === 'link' ? 'editor.link.label' : 'editor.floating.label')}
      onKeyDown={onBarKeyDown}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
      }}
      className={`bg-raised text-ink border-line fixed z-50 flex items-center gap-0.5 rounded-lg border p-1 shadow-lg max-w-[calc(100vw-8px)] flex-wrap ${
        reduced ? '' : 'float-in'
      }`}
    >
      {mode === 'tools' && [
        ...tools.map((id, index) => command(index, id)),
        separator('s1'),
        button(tools.length, 'style', 'text', t('editor.block.turn'), () => setMode('kinds'), {
          pressed: false,
          expanded: false,
        }),
        button(
          tools.length + 1,
          'quote',
          COMMANDS.quote.icon,
          t('editor.command.quote'),
          () => run(COMMANDS.quote),
          {
            pressed: COMMANDS.quote.isActive?.(view.state) ?? false,
            keys: COMMANDS.quote.keys,
            aria: COMMANDS.quote.aria,
          },
        ),
      ]}
      {mode === 'kinds' && [
        button(0, 'back', 'chevronLeft', t('editor.floating.back'), () => setMode('tools')),
        separator('s2'),
        ...KINDS.map((id, index) => command(index + 1, id)),
      ]}
      {mode === 'link' && (
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            saveLink();
          }}
        >
          <input
            // The field is what the person came for: it takes the focus at once.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                backToText();
              }
            }}
            inputMode="url"
            spellCheck={false}
            aria-label={t('editor.link.label')}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'floating-link-error' : undefined}
            placeholder={t('editor.link.placeholder')}
            className="placeholder:text-ink-3 bg-sunken h-7 w-48 min-w-0 rounded-md px-2 text-[13px] outline-none"
          />
          <button
            type="submit"
            aria-label={t('editor.link.apply')}
            title={t('editor.link.apply')}
            className="text-ink-2 hover:text-ink hover:bg-sunken grid h-7 w-7 place-items-center rounded-md"
          >
            <Icon name="check" />
          </button>
          {existingLink && (
            <button
              type="button"
              aria-label={t('editor.link.remove')}
              title={t('editor.link.remove')}
              onClick={() => {
                const spec = removeLink(view.state);
                applying.current = true;
                if (spec) view.dispatch(spec);
                applying.current = false;
                backToText();
              }}
              className="text-ink-2 hover:text-ink hover:bg-sunken grid h-7 w-7 place-items-center rounded-md"
            >
              <Icon name="trash" />
            </button>
          )}
          {invalid && (
            <span id="floating-link-error" role="alert" className="text-warning px-1 text-[12px]">
              {t('editor.link.invalid')}
            </span>
          )}
        </form>
      )}
    </div>,
    document.body,
  );
}
