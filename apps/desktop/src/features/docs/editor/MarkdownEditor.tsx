import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { editorTheme } from './editorTheme';
import { linkOpener } from './links';
import { markdownSupport } from './markdownSupport';
import { detectLineSeparator } from './lineBreaks';
import { liveMarkdown } from './liveMarkdown';
import { tableGrids } from './tableGrid';
import { toggleTask } from './taskList';

function lineSeparator(text: string) {
  const separator = detectLineSeparator(text);
  return separator ? [EditorState.lineSeparator.of(separator)] : [];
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
}: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(onChange);
  const openLink = useRef(onOpenLink);
  useEffect(() => {
    latest.current = onChange;
    openLink.current = onOpenLink;
  }, [onChange, onOpenLink]);

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initialText,
        extensions: [
          // A file with Windows (or old Mac) line breaks keeps them when it is saved.
          ...lineSeparator(initialText),
          history(),
          // Draws the cursor itself, so it is always seen (the system one can be hidden by the
          // hidden markup of a heading, or while the window is not yet the active one).
          drawSelection(),
          // Cmd+Enter ticks a task; on any other line it falls through to the default.
          keymap.of([{ key: 'Mod-Enter', run: toggleTask }, ...defaultKeymap, ...historyKeymap]),
          markdownSupport(),
          EditorView.lineWrapping,
          liveMarkdown({ taskLabel, linkHint }),
          tableGrids,
          linkOpener((url) => openLink.current(url)),
          editorTheme,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true' }),
          EditorView.updateListener.of((update) => {
            // `sliceDoc` joins the lines with the file's own line break; `doc.toString()` would not.
            if (update.docChanged) latest.current(update.state.sliceDoc());
          }),
        ],
      }),
    });
    // A new doc ends with an empty line under its title: start writing there. Any other doc opens
    // at its start. (A position counts a line break as one, whatever the file uses.)
    if (/(\r?\n){2}$/.test(initialText)) {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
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
      view.destroy();
    };
    // The editor is created once per mount; text and label changes would need a new editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={host} className="h-full min-h-0" />;
}
