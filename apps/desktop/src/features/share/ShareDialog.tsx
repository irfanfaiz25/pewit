import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useEscapeLayer } from '@/lib/escapeLayers';
import {
  DEFAULT_SHARE_EXPIRY,
  SHARE_EXPIRIES,
  type Share,
  type ShareExpiry,
  type ShareKind,
} from '@/lib/ipc/share';
import { hasSeenExplainer, markExplainerSeen } from './explainer';
import { shareErrorKey } from './shareErrors';
import { endDate } from './shareTime';
import type { SharesControl } from './useShares';

interface ShareDialogProps {
  kind: ShareKind;
  itemId: string;
  /** The name of the doc or note, shown in the heading. */
  title: string;
  shares: SharesControl;
  onClose: () => void;
}

type Step = 'explain' | 'choose' | 'done';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Makes a link for one doc or note: a short explainer the first time, then how long it lasts, then the result.
 * Nothing leaves the Mac until "Create link" is pressed.
 */
export function ShareDialog({ kind, itemId, title, shares, onClose }: ShareDialogProps) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<Step>(() => (hasSeenExplainer() ? 'choose' : 'explain'));
  const [days, setDays] = useState<ShareExpiry>(DEFAULT_SHARE_EXPIRY);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<Share | null>(null);
  const [copied, setCopied] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const { error, clearError } = shares;

  // Focus moves into the dialog and comes back to where it was when the dialog closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    clearError();
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => before?.focus?.();
  }, [clearError]);
  // Each step has its own first control; focus it when the step changes.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [step]);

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

  const create = async () => {
    if (creating) return;
    setCreating(true);
    const result = await shares.create(kind, itemId, days);
    setCreating(false);
    if (result) {
      setMade(result.share);
      setCopied(result.copied);
      setStep('done');
    }
  };

  const offline = error?.code === 'offline';
  const primary =
    'bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold disabled:opacity-50';
  const secondary = 'text-ink-2 hover:text-ink h-8 rounded-md px-3 text-[12px] font-medium';

  return createPortal(
    <div className="bg-ink/40 fixed inset-0 z-50 grid place-items-center p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="bg-raised border-line text-ink flex w-full max-w-[340px] flex-col gap-3 rounded-xl border p-4"
      >
        <h2 id={headingId} className="truncate font-serif text-[18px] font-semibold">
          {step === 'explain' ? t('share.explainer.title') : t('share.dialog.title', { title })}
        </h2>

        {step === 'explain' && (
          <>
            <p className="text-[13px]">{t('share.explainer.body')}</p>
            <p className="text-ink-2 text-[12px]">{t('share.explainer.extra')}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={secondary}>
                {t('share.dialog.cancel')}
              </button>
              <button
                type="button"
                data-autofocus
                onClick={() => {
                  markExplainerSeen();
                  setStep('choose');
                }}
                className={primary}
              >
                {t('share.explainer.continue')}
              </button>
            </div>
          </>
        )}

        {step === 'choose' && (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-ink-2 text-[12px]">{t('share.dialog.expiry')}</span>
              <SegmentedControl
                label={t('share.dialog.expiry')}
                options={SHARE_EXPIRIES.map(String)}
                value={String(days)}
                onChange={(value) => setDays(Number(value) as ShareExpiry)}
                renderOption={(value) => t('share.dialog.day', { count: Number(value) })}
                fill
              />
            </div>
            <p className="text-ink-2 text-[12px]">{t('share.dialog.hint')}</p>
            {error && (
              <p role="alert" className="text-warning text-[12px]">
                {t(shareErrorKey(error), { defaultValue: t('errors.unknown') })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={secondary}>
                {t('share.dialog.cancel')}
              </button>
              <button
                type="button"
                data-autofocus
                disabled={creating}
                onClick={() => void create()}
                className={primary}
              >
                {creating
                  ? t('share.dialog.creating')
                  : offline
                    ? t('share.needsInternet')
                    : t('share.dialog.create')}
              </button>
            </div>
          </>
        )}

        {step === 'done' && made && (
          <>
            <p role="status" className="text-[13px] font-medium">
              {copied ? t('share.dialog.created') : t('share.dialog.copyFailed')}
            </p>
            <p className="text-ink-2 text-[12px]">
              {t('share.dialog.ends', { date: endDate(made.expiresAt, i18n.language) })}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => void shares.copy(made)} className={secondary}>
                {t('share.dialog.copyAgain')}
              </button>
              <button type="button" data-autofocus onClick={onClose} className={primary}>
                {t('share.dialog.done')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
