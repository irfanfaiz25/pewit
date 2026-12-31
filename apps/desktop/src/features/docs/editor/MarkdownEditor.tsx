import { breakMarksKeymap } from './breakMarks';
import { defaultKeymap, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  keymap,
  placeholder as placeholderText,
  type Command,
  type KeyBinding,
  type ViewUpdate,
} from '@codemirror/view';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useMarkdownMarks } from '@/lib/editorPrefs';
import { useTranslation } from 'react-i18next';
import { askPlainPaste } from '@/lib/pastePlain';
import { BlockHandle } from './BlockHandle';
import { blockKeys } from './blockKeys';
import { blockLooks } from './blockLooks';
import { caretFocus } from './caretFocus';
import { EditorFind } from './EditorFind';
import { findSupport, openSearchPanel } from './find';
import { compactEditorTheme, editorTheme, paneEditorTheme } from './editorTheme';
import { FloatingToolbar } from './FloatingToolbar';
import { SlashMenu } from './SlashMenu';
import { TableBar } from './TableBar';
import { tableEditing } from './tableEditing';
import { formattingKeymap } from './commands';
import { linkOpener } from './links';
import { markdownSupport } from './markdownSupport';
import { detectLineSeparator } from './lineBreaks';
import { liveMarkdown, marksMode } from './liveMarkdown';
import { tableGrids } from './tableGrid';
import { pasteText } from './pasteText';
import { toggleTask } from './taskList';
import { undoHistory } from './undoHistory';

const THEMES = { page: editorTheme, compact: compactEditorTheme, pane: paneEditorTheme };

/** What a toolbar or the owner of the editor can do with it, through its `ref`. */
export interface EditorControl {
  /** Runs an editor command (a formatting one, say) and gives the focus back to the text. */
  run: (command: Command) => boolean;
  /** The text of the main selection; empty when nothing is selected. */
  selectedText: () => string;
  focus: () => void;
  /** Opens the find bar, where the editor has one (`page`), and gives its field the focus. */
  find: () => void;
  /** The editor's state now (for pressed buttons); null before it exists. */
  state: () => EditorState | null;
  /** Calls back after every change of text, selection or focus; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
}

interface MarkdownEditorProps {
  /** The text to start with. To show other text, mount the editor again (give it a new `key`). */
  initialText: string;
  onChange: (text: string) => void;
  /** Accessible name of the text area. */
  label: string;
  /** Accessible name of a task checkbox, and the tooltip of a link. */
  taskLabel: string;
  linkHint: string;
  /** Called with a web address when the user Cmd+clicks a link. */
  onOpenLink: (url: string) => void;
  /** Cmd+Enter: when given it wins over ticking a task (a note saves on it). */
  onSubmit?: () => void;
  /** Takes the focus when it opens, and again when the window becomes active. Default true. */
  takeFocus?: boolean;
  /**
   * `page` fills a doc window; `compact` sits in a note card (smaller text, no side margins, grows
   * to a limit); `pane` is the compact look filling a popped note's window.
   */
  variant?: 'page' | 'compact' | 'pane';
  /** Shown while the text is empty. */
  placeholder?: string;
  /** The toolbar over a selection (15B). Default true. */
  floatingToolbar?: boolean;
  /** The `/` menu of blocks (15C). Default true. */
  slashMenu?: boolean;
  /** The bar over a table the cursor is in (15D). Default true. */
  tableBar?: boolean;
  /** What this text has besides (the secrets of a note); read once, when the editor is made. */
  extension?: Extension;
  ref?: Ref<EditorControl>;
}

/**
 * A markdown editor (CodeMirror 6) with live styling. It does not keep the text in React state:
 * the editor owns it and reports every change, so typing never re-renders the page.
 */
export function MarkdownEditor({
  initialText,
  onChange,
  label,
  taskLabel,
  linkHint,
  onOpenLink,
  onSubmit,
  takeFocus = true,
  variant = 'page',
  placeholder,
  floatingToolbar = true,
  slashMenu = true,
  tableBar = true,
  extension,
  ref,
}: MarkdownEditorProps) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  // A note is short; find is for a doc in a window of its own (D-151).
  const hasFind = variant === 'page';
  const [findHost, setFindHost] = useState<HTMLElement | null>(null);
  const editor = useRef<EditorView | null>(null);
  // The view, for the floating toolbar, which is drawn once the editor exists.
  const [shownView, setShownView] = useState<EditorView | null>(null);
  const listeners = useRef(new Set<(update: ViewUpdate) => void>());
  const subscribe = useCallback((listener: (update: ViewUpdate) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  // The marks setting can change while the editor is open (from Settings, in any window).
  const marks = useMarkdownMarks();
  const marksSlot = useRef(new Compartment());
  const marksAtStart = useRef(marks);
  useEffect(() => {
    editor.current?.dispatch({ effects: marksSlot.current.reconfigure(marksMode.of(marks)) });
  }, [marks]);
  const latest = useRef(onChange);
  const openLink = useRef(onOpenLink);
  const submit = useRef(onSubmit);
  useEffect(() => {
    latest.current = onChange;
    openLink.current = onOpenLink;
    submit.current = onSubmit;
  }, [onChange, onOpenLink, onSubmit]);

  useImperativeHandle(
    ref,
    () => ({
      run: (command) => {
        const view = editor.current;
        if (!view) return false;
        const done = command(view);
        view.focus();
        return done;
      },
      selectedText: () => {
        const state = editor.current?.state;
        if (!state) return '';
        const { from, to } = state.selection.main;
        return state.sliceDoc(from, to);
      },
      focus: () => editor.current?.focus(),
      find: () => {
        if (editor.current && hasFind) openSearchPanel(editor.current);
      },
      state: () => editor.current?.state ?? null,
      subscribe: (listener) => subscribe(() => listener()),
    }),
    [subscribe, hasFind],
  );

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    // Read when the key is pressed, so an owner that gains or drops `onSubmit` is still followed.
    const submitKey: KeyBinding = {
      key: 'Mod-Enter',
      run: () => {
        if (!submit.current) return false;
        submit.current();
        return true;
      },
    };
    // A file with Windows (or old Mac) line breaks keeps them when it is saved. In the editor every line break is `\n`.
    const separator = detectLineSeparator(initialText) ?? '\n';
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initialText,
        extensions: [
          undoHistory(),
          ...(extension ? [extension] : []),
          // Draws the cursor itself, so it is always seen (the system one can be hidden by the
          // hidden markup of a heading, or while the window is not yet the active one), and keeps
          // it shown while the person types in a panel that macOS does not count as focused.
          drawSelection(),
          caretFocus(),
          // Table keys (Tab, Enter, Esc) come before the editor's own (15D).
          pasteText(askPlainPaste),
          tableEditing(),
          // Then those of lists, quotes and code (21C).
          blockKeys,
          // Before the default keymap, where Esc would only drop the selection.
          ...(hasFind
            ? [
                findSupport(setFindHost, {
                  'current match': t('find.current'),
                  'on line': t('find.onLine'),
                }),
              ]
            : []),
          // Formatting first (the default keymap takes Mod-i). Cmd+Enter submits when the owner
          // asks for it, else ticks a task; on any other line it falls through to the default.
          keymap.of([
            ...formattingKeymap,
            submitKey,
            { key: 'Mod-Enter', run: toggleTask },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          markdownSupport(),
          // Enter steps out of bold and friends first, so the break never splits their marks.
          breakMarksKeymap,
          EditorView.lineWrapping,
          marksSlot.current.of(marksMode.of(marksAtStart.current)),
          liveMarkdown({ taskLabel, linkHint }),
          blockLooks(
            {
              language: t('editor.code.language'),
              plain: t('editor.code.plain'),
              copy: t('editor.code.copy'),
              copied: t('editor.code.copied'),
              slash: slashMenu ? t('editor.hint.slash') : '',
              heading: (level) => t('editor.hint.heading', { level }),
            },
            !placeholder,
          ),
          tableGrids,
          linkOpener((url) => openLink.current(url)),
          THEMES[variant],
          ...(placeholder ? [placeholderText(placeholder)] : []),
          EditorView.contentAttributes.of({
            'aria-label': label,
            'aria-multiline': 'true',
            // Tab belongs to the text, so it says how to leave. In a note card Esc is said by the note.
            ...(variant === 'compact' ? {} : { 'aria-description': t('editor.hint.leave') }),
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              latest.current(update.state.doc.sliceString(0, undefined, separator));
            }
            for (const listener of listeners.current) listener(update);
          }),
        ],
      }),
    });
    editor.current = view;
    // The editor is made here, outside React; the toolbar needs it as state to be drawn.
    setShownView(view);
    // A new doc ends with an empty line under its title: start writing there. Any other doc opens
    // at its start. (A position counts a line break as one, whatever the file uses.)
    if (/(\r?\n){2}$/.test(initialText)) {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    }
    if (!takeFocus) {
      return () => {
        editor.current = null;
        setShownView(null);
        view.destroy();
      };
    }
    view.focus();
    // The window may only become the active one a moment after the editor was made.
    // Only when nothing else has it: the title field, for one, must keep a focus the user gave it.
    const refocus = () => {
      const active = document.activeElement;
      if (!view.hasFocus && (active === null || active === document.body)) view.focus();
    };
    const frame = requestAnimationFrame(refocus);
    window.addEventListener('focus', refocus);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('focus', refocus);
      editor.current = null;
      setShownView(null);
      view.destroy();
    };
    // The editor is created once per mount; text and label changes would need a new editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div ref={host} className={variant === 'compact' ? 'min-h-0' : 'h-full min-h-0'} />
      {floatingToolbar && shownView && <FloatingToolbar view={shownView} subscribe={subscribe} />}
      {slashMenu && shownView && <SlashMenu view={shownView} subscribe={subscribe} />}
      {variant === 'page' && shownView && <BlockHandle view={shownView} subscribe={subscribe} />}
      {findHost && shownView && (
        <EditorFind view={shownView} host={findHost} subscribe={subscribe} />
      )}
      {tableBar && shownView && <TableBar view={shownView} subscribe={subscribe} />}
    </>
  );
}
