import { useEffect, useState } from 'react';

/**
 * A picture as a `data:` address: `undefined` while it is read, `null` when its file is gone. It is read again when `version`
 * changes, and the one it had stays until then, so nothing flickers. `load` has to stay the same between renders.
 */
export function usePicture(
  load: (id: string) => Promise<string>,
  id: string | undefined,
  version: string | undefined,
): string | null | undefined {
  const [shown, setShown] = useState<{ id: string; src: string | null } | null>(null);
  useEffect(() => {
    if (id === undefined || version === undefined) return;
    let left = false;
    load(id).then(
      (src) => !left && setShown({ id, src }),
      () => !left && setShown({ id, src: null }),
    );
    return () => {
      left = true;
    };
  }, [load, id, version]);
  return shown && shown.id === id ? shown.src : undefined;
}
