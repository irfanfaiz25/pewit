import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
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
    view.focus();
    return () => view.destroy();
    // The editor is created once per mount; text and label changes would need a new editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={host} className="h-full min-h-0" />;
}
