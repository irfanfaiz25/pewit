import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { DocEditorView } from '@/features/docs/DocEditorView';
import { useDocEditor, type DocEditor } from '@/features/docs/useDocEditor';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriDataApi } from '@/lib/ipc/data';

/** Keeps the window title in step with the doc, and saves before the window closes. */
function useEditorWindow(editor: DocEditor) {
  const { flush } = editor;
  const title = editor.doc?.title;

  useEffect(() => {
    if (title) void getCurrentWindow().setTitle(title);
  }, [title]);

  useEffect(() => {
    const current = getCurrentWindow();
    const unlisten = current.onCloseRequested(async (event) => {
      event.preventDefault();
      await flush();
      // Unsaved text is never thrown away silently: a blocked save keeps the window open, and the
      // banner offers "Close without saving".
      if (editor.status === 'conflict' || editor.status === 'missing') return;
      await current.destroy();
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [flush, editor.status]);
}

/** The editor window of one doc (`?w=editor&doc=<id>`). */
export function EditorWindow({ docId }: { docId: string }) {
  const editor = useDocEditor(tauriDataApi, docId);
  useEditorWindow(editor);
  return (
    <DocEditorView
      editor={editor}
      onDiscard={() => void getCurrentWindow().destroy()}
      // The native side opens only http and https addresses, and checks again.
      onOpenLink={(url) => void tauriCaptureApi.openLink(url).catch(() => {})}
    />
  );
}
