import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { EditorView } from '@codemirror/view';
import i18n from '@/lib/i18n';
import '@/styles/index.css';
import { EditorToolbar } from '@/features/docs/editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from '@/features/docs/editor/MarkdownEditor';

// The real editor with its toolbar, and nothing of the app around it. The tests set and read the text through `editor`.
declare global {
  interface Window {
    editor?: {
      set(text: string, from: number, to: number): void;
      text(): string;
      at(): number;
      /** Types at the cursor and draws it at once. */
      type(text: string): void;
    };
  }
}

function Page() {
  const control = useRef<EditorControl>(null);
  const take = (view: EditorView) => {
    window.editor = {
      set: (text, from, to) => {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: from, head: to },
        });
        view.focus();
      },
      text: () => view.state.doc.toString(),
      at: () => view.state.selection.main.head,
      type: (text) => {
        view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.type' });
        void view.dom.offsetHeight;
      },
    };
    return true;
  };
  return (
    <div style={{ width: 720, margin: '40px auto' }}>
      <EditorToolbar editor={control} />
      <div style={{ height: 400 }} data-testid="editor">
        <MarkdownEditor
          ref={control}
          initialText=""
          onChange={() => {}}
          label="Text"
          taskLabel="Task"
          linkHint="Open"
          onOpenLink={() => {}}
        />
      </div>
      <button type="button" onClick={() => control.current?.run(take)}>
        Ready
      </button>
    </div>
  );
}

void i18n.changeLanguage('en').then(() => {
  const root = document.getElementById('root');
  if (root) createRoot(root).render(<Page />);
});
