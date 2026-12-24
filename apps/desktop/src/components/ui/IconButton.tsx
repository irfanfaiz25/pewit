import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** The accessible name; also the tooltip, so an icon-only button is never unlabeled. */
  label: string;
  /** Tooltip, when it should say less than the label (for example "Delete"). */
  tip?: string;
  size?: 'sm' | 'md';
  /** `quiet` follows the theme; `onDark` is for the notch, which is always dark. */
  tone?: 'quiet' | 'onDark';
  /** Filled icon, for a toggle that is on (sets `aria-pressed`). */
  pressed?: boolean;
  /** Shown only while the row has the pointer or focus. */
  revealOnHover?: boolean;
}

const BOX = { sm: 'h-6 w-6', md: 'h-7 w-7' } as const;
const TONE = {
  quiet: 'text-ink-2 hover:text-ink',
  onDark: 'rounded-full text-ink-2 hover:text-ink hover:bg-raised',
} as const;

/** A square button with one icon. Put it inside an element with the `group` class to use `revealOnHover`. */
export function IconButton({
  icon,
  label,
  tip,
  size = 'md',
  tone = 'quiet',
  pressed,
  revealOnHover = false,
  className = '',
  ...rest
}: IconButtonProps) {
  const reveal = revealOnHover
    ? 'opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100'
    : 'transition-colors';
  return (
    <button
      type="button"
      aria-label={label}
      title={tip ?? label}
      aria-pressed={pressed}
      className={`grid shrink-0 place-items-center ${tone === 'quiet' ? 'rounded-md' : ''} ${BOX[size]} ${TONE[tone]} ${reveal} ${
        pressed ? 'text-clay-text' : ''
      } ${className}`}
      {...rest}
    >
      <Icon
        name={icon}
        size={size === 'sm' ? 'sm' : 'md'}
        fill={pressed ? 'currentColor' : 'none'}
      />
    </button>
  );
}
