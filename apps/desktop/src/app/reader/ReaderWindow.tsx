import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { useDocExport } from '@/features/docs/export/useDocExport';
import { ReaderView } from '@/features/docs/ReaderView';
import { toUiError, tauriDataApi, type Doc, type UiError } from '@/lib/ipc/data';
import { tauriExportApi } from '@/lib/ipc/export';

/** The doc as it is in its file, read again whenever something changes. */
function useReadDoc(id: string) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const textRef = useRef('');
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const read = await tauriDataApi.docsRead(id);
      if (mine !== request.current) return;
      textRef.current = read.content;
      setDoc(read.doc);
      setText(read.content);
      setError(null);
    } catch (failure) {
      if (mine === request.current) setError(toUiError(failure));
    }
  }, [id]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  const reload = useCallback(() => void load(), [load]);
  useReloadOnChange(tauriDataApi, reload);

  return { doc, text, error, getText: () => textRef.current };
}

/** The reading-view window of one doc (`?w=reader&doc=<id>`). */
export function ReaderWindow({ docId }: { docId: string }) {
  const { doc, text, error, getText } = useReadDoc(docId);
  const exporter = useDocExport(tauriExportApi, {
    docId,
    fileName: doc?.path.split('/').pop() ?? '',
    getText,
  });
  useEffect(() => {
    if (doc?.title) void getCurrentWindow().setTitle(doc.title);
  }, [doc?.title]);
  return <ReaderView doc={doc} text={text} error={error} exporter={exporter} />;
}
