import { useEffect, useState, type DragEvent } from 'react';

/** Pictures that come from outside: pasted, or dropped on the list or on a card. */

const picturesIn = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));

type Take = (files: File[]) => unknown;

/** Words that bring a picture of themselves along, as from Excel and Word. In a field the words are meant. */
const isWords = ({ target, clipboardData: data }: ClipboardEvent) =>
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
  // A file copied in Finder has its name as text, but no HTML.
  !!data?.getData('text/html') &&
  !!data.getData('text/plain').trim();

/** ⌘V with pictures anywhere in the window. `take` has to stay the same between renders. */
export function usePastedPictures(take: Take) {
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = picturesIn(event.clipboardData);
      if (files.length === 0 || isWords(event)) return;
      event.preventDefault();
      void take(files);
    };
    // WebKit offers Paste outside a field only when the page says it wants it.
    const onBeforePaste = (event: Event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('beforepaste', onBeforePaste);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('beforepaste', onBeforePaste);
    };
  }, [take]);
}

/** Files dropped on an element: `on` goes on it, and `dropping` says that some are held over it. */
export function useDroppedPictures(take: Take) {
  const [dropping, setDropping] = useState(false);
  const hold = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDropping(true);
  };
  return {
    dropping,
    on: {
      onDragEnter: hold,
      onDragOver: hold,
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setDropping(false);
        const files = picturesIn(event.dataTransfer);
        if (files.length > 0) void take(files);
      },
    },
  };
}
