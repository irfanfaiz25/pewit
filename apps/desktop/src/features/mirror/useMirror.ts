import { useCallback, useEffect, useState } from 'react';
import type { CameraApi } from '@/lib/ipc/camera';

/** The door to the mirror: whether it is open, and what outlives one look. */
export interface Mirror {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The question of macOS is on the screen and has the keyboard: the panel must not fold away under it. */
  asking: boolean;
  setAsking: (asking: boolean) => void;
  /** The name of the camera chosen last, until Pewit quits. */
  camera: string | null;
  setCamera: (name: string) => void;
}

/** Holds the door, and closes it when nobody can see the screen any more. */
export function useMirror(api: Pick<CameraApi, 'onStop'>): Mirror {
  const [open, setDoor] = useState(false);
  const [asking, setAsking] = useState(false);
  const [camera, setCamera] = useState<string | null>(null);

  const setOpen = useCallback((next: boolean) => {
    setDoor(next);
    setAsking(false);
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void api
      .onStop(() => setOpen(false))
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [api, setOpen]);

  return { open, setOpen, asking, setAsking, camera, setCamera };
}
