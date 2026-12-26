import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { UiError } from '@/lib/ipc/data';
import { findingPicture } from '@/lib/ipc/findings';
import { previewPage } from './previewPage';
import { shareErrorKey } from './shareErrors';

interface SharePreviewProps {
  /** The payload text a link would carry, or null while it is being made. */
  text: string | null;
  /** Why it could not be made (over the size limit, a missing item). */
  error: UiError | null;
  onClose: () => void;
  /** The picture a link would show for a finding. */
  picture?: (findingId: string) => Promise<string>;
}

const sharedPicture = (findingId: string) => findingPicture(findingId, 'shared');

/**
 * Shows what a reader will see before any link exists (13G, D-093): the payload Pewit would send, drawn by the
 * shared page's own code inside a shadow root with the page's own stylesheet. Nothing is sent. Links inside it go
 * nowhere (except between the docs of a bundle), so the preview can never take the window somewhere else. Above it,
 * what the reader will not get: pictures, diagrams, links to files that do not travel with it, or all of it when it is
 * over the size limit.
 */
export function SharePreview({ text, error, onClose, picture = sharedPicture }: SharePreviewProps) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const host = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState(0);
  const page = useMemo(
    () => (text === null ? null : previewPage(text, i18n.language, picture)),
    [text, i18n.language, picture],
  );

  useEscapeLayer(onClose, true);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    back.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element || !page) return;
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    page.draw(root, position, setPosition);
    // The page's own handlers (links between docs, headings) run first; then any link is kept from leaving.
    const stay = (event: Event) => {
      const mouse = event as MouseEvent;
      const link = (event.target as Element | null)?.closest?.('a');
      if (!link) return;
      if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey || mouse.button !== 0) {
        event.stopPropagation();
      }
      event.preventDefault();
    };
    const guard = (event: Event) => {
      const mouse = event as MouseEvent;
      if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey || mouse.button !== 0) {
        if ((event.target as Element | null)?.closest?.('a')) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    };
    root.addEventListener('click', guard, true);
    root.addEventListener('click', stay);
    return () => {
      root.removeEventListener('click', guard, true);
      root.removeEventListener('click', stay);
    };
  }, [page, position]);

  const marks = page?.marks;
  const notes: string[] = [];
  if (error) notes.push(t(shareErrorKey(error), { defaultValue: t('errors.unknown') }));
  if (text !== null && !page) notes.push(t('share.preview.unreadable'));
  if (marks?.images) notes.push(t('share.preview.images', { count: marks.images }));
  if (marks?.diagrams) notes.push(t('share.preview.diagrams', { count: marks.diagrams }));
  if (marks?.unlinked) notes.push(t('share.preview.unlinked', { count: marks.unlinked }));

  return createPortal(
    <div className="bg-ink/40 fixed inset-0 z-50 grid place-items-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="bg-raised border-line text-ink flex h-full max-h-[720px] w-full max-w-[760px] flex-col gap-3 rounded-xl border p-4"
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={headingId} className="font-serif text-[18px] font-semibold">
              {t('share.preview.title')}
            </h2>
            <p className="text-ink-2 text-[12px]">{t('share.preview.hint')}</p>
          </div>
          <button
            ref={back}
            type="button"
            onClick={onClose}
            className="bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold"
          >
            {t('share.preview.back')}
          </button>
        </div>
        {notes.length > 0 && (
          <ul
            aria-label={t('share.preview.marks')}
            className="bg-sunken text-ink flex flex-col gap-0.5 rounded-lg px-3 py-2 text-[12px]"
          >
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        <div className="border-line min-h-0 flex-1 overflow-auto rounded-lg border">
          {text === null && !error ? (
            <p role="status" className="text-ink-2 p-4 text-[12px]">
              {t('share.preview.loading')}
            </p>
          ) : (
            <div ref={host} data-testid="share-preview-page" />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
