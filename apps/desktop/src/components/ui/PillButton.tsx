import type { ButtonHTMLAttributes } from 'react';

interface PillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `ember` is the one thing to do; `soft` is any other. */
  tone?: 'ember' | 'soft';
  size?: 'sm' | 'md';
}

const TONE = {
  ember: 'bg-clay text-on-clay hover:bg-clay-hover font-semibold',
  soft: 'bg-raised text-ink hover:bg-ink/20 font-medium',
} as const;
const SIZE = { sm: 'h-7 px-3 text-[12px]', md: 'h-9 px-[18px] text-[13px]' } as const;

/** A round button with words, for an action in the notch. */
export function PillButton({
  tone = 'soft',
  size = 'md',
  className = '',
  ...rest
}: PillButtonProps) {
  return (
    <button
      type="button"
      className={`shrink-0 cursor-default rounded-full whitespace-nowrap transition-colors disabled:opacity-50 ${TONE[tone]} ${SIZE[size]} ${className}`}
      {...rest}
    />
  );
}
