import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { Share } from '@/lib/ipc/share';
import { ShareQrCode } from './ShareQrCode';
import type { SharesControl } from './useShares';

/** The buttons at the foot of a share dialog. */
export const PRIMARY =
  'bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold disabled:opacity-50';
export const SECONDARY =
  'text-ink-2 hover:text-ink h-8 rounded-md px-3 text-[12px] font-medium disabled:opacity-50';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ShareFrameProps {
  title: string;
  /** Each step has its own first control (`data-autofocus`), which gets the focus when the step changes. */
  step: string;
  children: ReactNode;
  /** Shown over the dialog: the preview. */
  over?: ReactNode;
  onClose: () => void;
}

/** The window of a share dialog: focus moves in, stays in, and goes back to where it was. Escape closes it. */
export function ShareFrame({ title, step, children, over, onClose }: ShareFrameProps) {
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [step]);

  // The preview, when open, is the newer layer: Escape closes it first.
  useEscapeLayer(onClose, true);

  // Tab stays inside the dialog: from the last control it goes to the first, and back.
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const keepFocusInside = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    node.addEventListener('keydown', keepFocusInside);
    return () => node.removeEventListener('keydown', keepFocusInside);
  }, []);

  return createPortal(
    <div className="bg-ink/40 fixed inset-0 z-50 grid place-items-center p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="bg-raised border-line text-ink flex max-h-full w-full max-w-[340px] flex-col gap-3 overflow-y-auto rounded-xl border p-4"
      >
        <h2 id={headingId} className="shrink-0 truncate font-serif text-[18px] font-semibold">
          {title}
        </h2>
        {children}
      </div>
      {over}
    </div>,
    document.body,
  );
}

/** The first time anything is shared: what happens to it. */
export function ShareExplainer({
  onCancel,
  onContinue,
}: {
  onCancel: () => void;
  onContinue: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <p className="text-[13px]">{t('share.explainer.body')}</p>
      <p className="text-ink-2 text-[12px]">{t('share.explainer.extra')}</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={SECONDARY}>
          {t('share.dialog.cancel')}
        </button>
        <button type="button" data-autofocus onClick={onContinue} className={PRIMARY}>
          {t('share.explainer.continue')}
        </button>
      </div>
    </>
  );
}

/** The last step: what happened, until when the link works, and its QR code. */
export function ShareMade({
  share,
  shares,
  said,
  ends,
  qr = true,
  onClose,
}: {
  share: Share;
  shares: SharesControl;
  said: string;
  ends: string;
  qr?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <p role="status" className="text-[13px] font-medium">
        {said}
      </p>
      <p className="text-ink-2 text-[12px]">{ends}</p>
      {qr && <ShareQrCode share={share} shares={shares} />}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => void shares.copy(share)} className={SECONDARY}>
          {t('share.dialog.copyAgain')}
        </button>
        <button type="button" data-autofocus onClick={onClose} className={PRIMARY}>
          {t('share.dialog.done')}
        </button>
      </div>
    </>
  );
}
