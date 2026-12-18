import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { UiError } from '@/lib/ipc/data';
import {
  DEFAULT_SHARE_EXPIRY,
  SHARE_EXPIRIES,
  type BundleOffer,
  type ListOffer,
  type Share,
  type ShareExpiry,
  type ShareKind,
} from '@/lib/ipc/share';
import { defaultChoice, fits, formatSize, totalBytes } from './bundleChoice';
import { canShareList, chosenInOrder, ListChoice } from './ListChoice';
import { ShareQrCode } from './ShareQrCode';
import { hasSeenExplainer, markExplainerSeen } from './explainer';
import { shareErrorKey } from './shareErrors';
import { endDate } from './shareTime';
import type { SharesControl } from './useShares';

interface ShareDialogProps {
  kind: ShareKind;
  itemId: string;
  /** The name of the doc or note (for a list, the Space), shown in the heading. */
  title: string;
  shares: SharesControl;
  /** Set to keep this link for longer instead of making a new one: no explainer, and nothing is published. */
  extend?: Share;
  onClose: () => void;
}

type Step = 'explain' | 'choose' | 'done';

// The preview carries the shared page's renderer and stylesheet: loaded only when it is asked for (startup budget).
const SharePreview = lazy(() =>
  import('./SharePreview').then((module) => ({ default: module.SharePreview })),
);

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Makes a link for one doc, note or todo list: a short explainer the first time, then how long it lasts (and, for a
 * doc, the docs it links to; for a list, which todos), then the result. Nothing leaves the Mac until "Create link"
 * is pressed.
 */
export function ShareDialog({ kind, itemId, title, shares, extend, onClose }: ShareDialogProps) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<Step>(() =>
    extend || hasSeenExplainer() ? 'choose' : 'explain',
  );
  const [days, setDays] = useState<ShareExpiry>(DEFAULT_SHARE_EXPIRY);
  const [creating, setCreating] = useState(false);
  // The docs this doc links to: offered once, and ticked unless they would not fit.
  const [offer, setOffer] = useState<BundleOffer | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  // The open todos of the Space, for a list: all chosen to start with.
  const [list, setList] = useState<ListOffer | null>(null);
  const [todos, setTodos] = useState<ReadonlySet<string>>(new Set());
  const { bundleOffer, listOffer } = shares;
  const [made, setMade] = useState<Share | null>(null);
  const [copied, setCopied] = useState(true);
  // The preview (13G): open while `previewing`, with the text a link would carry once it is made.
  const [previewing, setPreviewing] = useState(false);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<UiError | null>(null);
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

  useEffect(() => {
    if (extend || kind !== 'doc') return;
    let live = true;
    void bundleOffer(itemId).then((found) => {
      if (!live || !found || found.docs.length === 0) return;
      setOffer(found);
      setChosen(defaultChoice(found));
    });
    return () => {
      live = false;
    };
  }, [bundleOffer, extend, itemId, kind]);

  useEffect(() => {
    if (extend || kind !== 'todos') return;
    let live = true;
    void listOffer(itemId).then((found) => {
      if (!live || !found) return;
      setList(found);
      setTodos(new Set(found.todos.map((todo) => todo.todoId)));
    });
    return () => {
      live = false;
    };
  }, [listOffer, extend, itemId, kind]);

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

  const members = () => (kind === 'todos' ? (list ? chosenInOrder(list, todos) : []) : [...chosen]);

  const openPreview = async () => {
    setPreviewText(null);
    setPreviewError(null);
    setPreviewing(true);
    const result = await shares.preview(kind, itemId, members());
    if ('text' in result) setPreviewText(result.text);
    else setPreviewError(result.error);
  };

  const create = async () => {
    if (creating) return;
    setCreating(true);
    if (extend) {
      const extended = await shares.extend(extend, days);
      setCreating(false);
      if (extended) {
        setMade(extended);
        setStep('done');
      }
      return;
    }
    const result = await shares.create(kind, itemId, days, members());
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
          {step === 'explain'
            ? t('share.explainer.title')
            : t(extend ? 'share.dialog.extendTitle' : 'share.dialog.title', { title })}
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
            {offer && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="text-ink-2 mb-1 text-[12px]">
                  {t('share.bundle.title', { count: offer.docs.length })}
                </legend>
                <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto">
                  {offer.docs.map((doc) => (
                    <li key={doc.docId} className="flex items-center gap-2">
                      <Checkbox
                        label={doc.title}
                        checked={chosen.has(doc.docId)}
                        onChange={(on) =>
                          setChosen((current) => {
                            const next = new Set(current);
                            if (on) next.add(doc.docId);
                            else next.delete(doc.docId);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 truncate text-[12px]">{doc.title}</span>
                      <span className="text-ink-2 shrink-0 font-mono text-[11px]">
                        {formatSize(doc.bytes)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p
                  role={fits(offer, chosen) ? 'status' : 'alert'}
                  className={`font-mono text-[11px] ${fits(offer, chosen) ? 'text-ink-2' : 'text-warning'}`}
                >
                  {fits(offer, chosen)
                    ? t('share.bundle.size', {
                        used: formatSize(totalBytes(offer, chosen)),
                        max: formatSize(offer.maxBytes),
                      })
                    : t('share.bundle.tooBig', {
                        used: formatSize(totalBytes(offer, chosen)),
                        max: formatSize(offer.maxBytes),
                      })}
                </p>
              </fieldset>
            )}
            {kind === 'todos' && !extend && list && (
              <ListChoice offer={list} chosen={todos} onChange={setTodos} />
            )}
            <p className="text-ink-2 text-[12px]">
              {extend
                ? t('share.dialog.extendHint', { date: endDate(extend.expiresAt, i18n.language) })
                : t('share.dialog.hint')}
            </p>
            {error && (
              <p role="alert" className="text-warning text-[12px]">
                {t(shareErrorKey(error), { defaultValue: t('errors.unknown') })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {!extend && (
                <button
                  type="button"
                  onClick={() => void openPreview()}
                  disabled={kind === 'todos' && !canShareList(list, todos)}
                  className={`${secondary} mr-auto disabled:opacity-50`}
                >
                  {t('share.preview.open')}
                </button>
              )}
              <button type="button" onClick={onClose} className={secondary}>
                {t('share.dialog.cancel')}
              </button>
              <button
                type="button"
                data-autofocus
                disabled={
                  creating ||
                  (offer !== null && !fits(offer, chosen)) ||
                  (kind === 'todos' && !extend && !canShareList(list, todos))
                }
                onClick={() => void create()}
                className={primary}
              >
                {creating
                  ? t(extend ? 'share.dialog.extending' : 'share.dialog.creating')
                  : offline
                    ? t('share.needsInternet')
                    : t(extend ? 'share.dialog.extend' : 'share.dialog.create')}
              </button>
            </div>
          </>
        )}

        {step === 'done' && made && (
          <>
            <p role="status" className="text-[13px] font-medium">
              {extend
                ? t('share.dialog.extended')
                : copied
                  ? t('share.dialog.created')
                  : t('share.dialog.copyFailed')}
            </p>
            <p className="text-ink-2 text-[12px]">
              {t('share.dialog.ends', { date: endDate(made.expiresAt, i18n.language) })}
            </p>
            {!extend && <ShareQrCode share={made} shares={shares} />}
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
      {previewing && (
        <Suspense fallback={null}>
          <SharePreview
            text={previewText}
            error={previewError}
            onClose={() => setPreviewing(false)}
          />
        </Suspense>
      )}
    </div>,
    document.body,
  );
}
