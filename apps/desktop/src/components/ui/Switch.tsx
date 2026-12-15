interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name; the visible label lives next to the switch. */
  label: string;
  disabled?: boolean;
}

/** An on/off setting that takes effect at once. For a choice inside a form, use Checkbox. */
export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
        checked ? 'bg-clay' : 'bg-sunken border-ink-3 border'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full shadow-sm transition-transform ${
          checked ? 'bg-on-clay' : 'bg-ink-2'
        }`}
        style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
      />
    </button>
  );
}
