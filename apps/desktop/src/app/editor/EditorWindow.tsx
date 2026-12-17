import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { DocEditorView } from '@/features/docs/DocEditorView';
import { useDocEditor, type DocEditor } from '@/features/docs/useDocEditor';
import { useDocExport } from '@/features/docs/export/useDocExport';
import { tauriDataApi } from '@/lib/ipc/data';
import { useShares } from '@/features/share/useShares';
import { tauriExportApi } from '@/lib/ipc/export';
import { tauriShareApi } from '@/lib/ipc/share';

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
  const exporter = useDocExport(tauriExportApi, {
    docId,
    // The file name of the doc: the last part of its path.
    fileName: editor.doc?.path.split('/').pop() ?? '',
    getText: editor.getText,
    flush: editor.flush,
  });
  const shares = useShares(tauriShareApi);
  return (
    <DocEditorView
      editor={editor}
      exporter={exporter}
      shares={shares}
      onDiscard={() => void getCurrentWindow().destroy()}
      // The native side opens only http and https addresses, and checks again; a failure is shown.
      onOpenLink={(url) => void exporter.openLink(url)}
    />
  );
}
