import type { ButtonHTMLAttributes } from 'react';

/** Words that do something small on the card, without the weight of a button. */
export function QuietButton({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`text-ink-2 hover:text-ink hover:bg-field h-6 shrink-0 rounded-md px-1.5 text-[12px] whitespace-nowrap transition-colors disabled:opacity-40 ${className}`}
      {...rest}
    />
  );
}
