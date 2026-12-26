import { createContext, useCallback, useMemo, useState } from 'react';

export interface ModalHost {
  /** Where dialogs are drawn; null until it is there. */
  node: HTMLElement | null;
  /** A dialog is open. Returns what ends that. */
  hold: () => () => void;
}

/** Set by a window that draws its content in a part of itself (the notch). Without it dialogs cover the window. */
export const ModalHostContext = createContext<ModalHost | null>(null);

/** The host of a window: give `ref` to the element for dialogs; `open` says whether there is one. */
export function useModalHost(): {
  host: ModalHost;
  ref: (node: HTMLElement | null) => void;
  open: boolean;
} {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [count, setCount] = useState(0);
  const hold = useCallback(() => {
    setCount((now) => now + 1);
    return () => setCount((now) => now - 1);
  }, []);
  const host = useMemo(() => ({ node, hold }), [node, hold]);
  return { host, ref: setNode, open: count > 0 };
}
