import { useEffect, useState, type DragEvent } from 'react';

/** Pictures that come from outside: pasted, or dropped on the list or on a card. */

const picturesIn = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));

type Take = (files: File[]) => unknown;

/** ⌘V with pictures anywhere in the window. `take` has to stay the same between renders. */
export function usePastedPictures(take: Take) {
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = picturesIn(event.clipboardData);
      if (files.length === 0) return;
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
