import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { editorTheme } from './editorTheme';
import { liveMarkdown } from './liveMarkdown';

interface MarkdownEditorProps {
  /** The text to start with. To show other text, mount the editor again (give it a new `key`). */
  initialText: string;
  onChange: (text: string) => void;
  /** Accessible name of the text area. */
  label: string;
}

/**
 * A markdown editor (CodeMirror 6) with live styling. It does not keep the text in React state:
 * the editor owns it and reports every change, so typing never re-renders the page.
 */
export function MarkdownEditor({ initialText, onChange, label }: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initialText,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(),
          EditorView.lineWrapping,
          liveMarkdown,
          editorTheme,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current(update.state.doc.toString());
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
