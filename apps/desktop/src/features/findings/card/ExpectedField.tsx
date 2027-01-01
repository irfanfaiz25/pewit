import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** The most characters it holds; `domain/validation.rs` refuses more. */
export const MAX_EXPECTED = 1000;
/** From here on the card says how much is left. */
const COUNT_FROM = 900;
/** It grows to this many lines and scrolls after that. A line is as high as `LINE` in `domain/findings/card.rs`. */
const MOST_LINES = 6;
const LINE = 18;
/** Above and below the words together (`py-[9px]`). */
const PAD = 18;

/** What the card says while it is written in: the keys, or near the end how much is left. */
export function useExpectedHint(text: string): string {
  const { t } = useTranslation();
  return text.length >= COUNT_FROM
    ? t('findings.card.expectedLeft', { count: MAX_EXPECTED - text.length })
    : t('findings.card.expectedKeys');
}

interface ExpectedFieldProps {
  text: string;
  onText: (text: string) => void;
  /** How many lines it shows after the first, whenever that changes. */
  onMoreLines: (count: number) => void;
  onFocus: () => void;
  onBlur: () => void;
  /** The look of a field of the card. */
  field: string;
}

/** "What it should be" (D-203): one line that grows with what is written. Its Enter saves as in every field of the card; ⇧Enter starts a line. */
export function ExpectedField({
  text,
  onText,
  onMoreLines,
  onFocus,
  onBlur,
  field,
}: ExpectedFieldProps) {
  const { t } = useTranslation();
  const area = useRef<HTMLTextAreaElement>(null);
  const hint = useExpectedHint(text);

  const fit = useCallback(() => {
    const node = area.current;
    if (!node) return;
    const { scrollTop } = node;
    // As low as it goes, so what it needs can be read.
    node.style.height = '0';
    const lines = Math.max(1, Math.round((node.scrollHeight - PAD) / LINE));
    const shown = Math.min(lines, MOST_LINES);
    node.style.height = `${PAD + shown * LINE}px`;
    node.style.overflowY = lines > shown ? 'auto' : 'hidden';
    node.scrollTop = scrollTop;
    onMoreLines(shown - 1);
  }, [onMoreLines]);

  useLayoutEffect(fit, [fit, text]);
  // The card becomes wider when its first picture is a tall one, and the words then break elsewhere.
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  return (
    <>
      <textarea
        ref={area}
        rows={1}
        value={text}
        maxLength={MAX_EXPECTED}
        onChange={(event) => onText(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        aria-label={t('findings.card.expected')}
        aria-describedby="expected-hint"
        placeholder={t('findings.card.expectedHint')}
        className={`${field} resize-none py-[9px] text-[13px] leading-[18px]`}
      />
      <span id="expected-hint" className="sr-only">
        {hint}
      </span>
    </>
  );
}
