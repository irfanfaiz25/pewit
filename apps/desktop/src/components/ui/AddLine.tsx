import { useState } from 'react';
import { Icon } from './Icon';

interface AddLineProps {
  /** Accessible name of the field. */
  label: string;
  placeholder: string;
  /** What went wrong, in words; empty when nothing did. */
  error?: string;
  /** Adds what was typed; the field is emptied when it resolves true. */
  onAdd: (text: string) => Promise<boolean>;
}

/** The line at the foot of a list that adds to it with Enter. What it says stands in the room below, so nothing moves. */
export function AddLine({ label, placeholder, error = '', onAdd }: AddLineProps) {
  const [text, setText] = useState('');
  const submit = async () => {
    const line = text.trim();
    if (line && (await onAdd(line))) setText('');
  };
  return (
    <div className="relative">
      <div className="field bg-field flex h-[42px] items-center gap-2.5 rounded-xl px-3.5">
        <Icon name="plus" className="text-clay-text h-4 w-4 shrink-0" />
        <input
          value={text}
          maxLength={200}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
          aria-label={label}
          placeholder={placeholder}
          className="text-ink placeholder:text-field-hint min-w-0 flex-1 bg-transparent text-[14px] outline-none"
        />
      </div>
      <p
        role={error ? 'alert' : 'status'}
        className="text-warning absolute inset-x-3.5 top-full truncate text-[11px] leading-4"
      >
        {error}
      </p>
    </div>
  );
}
