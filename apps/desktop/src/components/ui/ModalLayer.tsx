import { useContext, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ModalHostContext } from './modalHost';

/**
 * The dimmed layer of a dialog, over the whole window or, in the notch, over the open panel only (D-166). While it is there
 * the panel has its full height: below a shorter one the window lets clicks through to the app behind.
 */
export function ModalLayer({ children }: { children: ReactNode }) {
  const host = useContext(ModalHostContext);
  const hold = host?.hold;
  useEffect(() => hold?.(), [hold]);

  return createPortal(
    <div
      className="bg-notch/60 fixed inset-0 z-50 grid place-items-center p-4"
      style={{ paddingTop: 'max(1rem, var(--modal-top, 0px))' }}
    >
      {children}
    </div>,
    host?.node ?? document.body,
  );
}
