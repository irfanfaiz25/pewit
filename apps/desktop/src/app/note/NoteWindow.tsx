import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { PoppedNoteView } from '@/features/notes/popped/PoppedNoteView';
import { usePoppedNote, type PoppedNote } from '@/features/notes/popped/usePoppedNote';
import { tauriDataApi } from '@/lib/ipc/data';
import { openWebLink } from '@/lib/openLink';

/** Keeps the window title in step with the note; closing saves first, then puts the note back. */
function useNoteWindow(popped: PoppedNote) {
  const { putBack, flush, phase } = popped;
  const title = popped.note?.title;

  useEffect(() => {
    void getCurrentWindow().setTitle(title?.trim() ? title : 'Pewit');
  }, [title]);

  useEffect(() => {
    const current = getCurrentWindow();
    const unlisten = current.onCloseRequested(async (event) => {
      event.preventDefault();
      // A note that is gone has nothing to save or put back; the window may just close.
      if (phase !== 'ready') {
        await current.destroy();
        return;
      }
      // Unsaved text is never thrown away: a failed save keeps the window open and says so.
      if (!(await flush())) return;
      // Closes the window (natively) once the note is back in the list.
      await putBack();
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [flush, putBack, phase]);
}

/** The window of one popped-out note (`?w=note&note=<id>&top=0|1`, D-071). */
export function NoteWindow({ noteId, onTop }: { noteId: string; onTop: boolean }) {
  const popped = usePoppedNote(tauriDataApi, noteId, onTop);
  useNoteWindow(popped);
  return (
    <PoppedNoteView
      popped={popped}
      onOpenLink={(url) => void openWebLink(url)}
      // A drag that cannot start leaves the window where it is; there is nothing to tell.
      onStartDrag={() =>
        void getCurrentWindow()
          .startDragging()
          .catch(() => undefined)
      }
    />
  );
}
