import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { shortText } from './marks';

interface MarkFieldProps {
  text: string;
  /** Where it is, in points from the top left of the drawing. */
  left: number;
  top: number;
  onText: (text: string) => void;
  /** Written: with Enter, or by going somewhere else. */
  onDone: (how: 'enter' | 'left') => void;
  onCancel: () => void;
}

/** Where a text on the picture is written (D-189). Enter puts it on, Esc leaves it as it was. */
export function MarkField({ text, left, top, onText, onDone, onCancel }: MarkFieldProps) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  /** It ends once: taking the field away may also say that it lost the focus. */
  const over = useRef(false);
  const end = (how: () => void) => {
    if (over.current) return;
    over.current = true;
    how();
  };
  return (
    <input
      ref={field}
      data-own-keys
      value={text}
      aria-label={t('findings.card.text')}
      placeholder={t('findings.card.textHint')}
      className="mark-field"
      style={{ left, top }}
      onChange={(event) => {
        const { value } = event.target;
        // Not while a letter is still being composed of several keys.
        onText((event.nativeEvent as InputEvent).isComposing ? value : shortText(value));
      }}
      onBlur={() => end(() => onDone('left'))}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          end(() => onDone('enter'));
        } else if (event.key === 'Escape') {
          event.preventDefault();
          end(onCancel);
        }
      }}
    />
  );
}
