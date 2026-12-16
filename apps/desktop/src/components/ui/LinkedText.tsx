import { useMemo, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { linkify } from '@/lib/linkify';
import { useMetaHint } from '@/lib/metaHint';

interface LinkedTextProps {
  text: string;
}

/**
 * Plain text with its web addresses marked as links. The links are not focusable and do nothing
 * on a plain click, so the text still behaves like the control it sits in (a title button opens
 * the editor); Cmd+click opens them, see `linkFromClick`. Keyboard users get the same links from
 * the row's menu.
 */
export function LinkedText({ text }: LinkedTextProps) {
  const { t } = useTranslation();
  const parts = useMemo(() => linkify(text), [text]);
  const hasLinks = parts.some((part) => part.kind === 'link');
  useMetaHint();
  if (!hasLinks) return text;
  return parts.map((part, index) =>
    part.kind === 'link' ? (
      <span
        key={index}
        className="inline-link"
        data-href={part.url}
        title={t('links.hint', { url: part.url })}
      >
        {part.text}
      </span>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  );
}

/** The address of the link a Cmd+click (or Ctrl+click) landed on, if it landed on one. */
export function linkFromClick(event: MouseEvent): string | null {
  if (!(event.metaKey || event.ctrlKey) || event.button !== 0) return null;
  const target = event.target;
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>('[data-href]')?.dataset.href ?? null;
}
