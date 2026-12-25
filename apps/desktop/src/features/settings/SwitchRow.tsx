import { Switch } from '@/components/ui/Switch';

/** A setting that is on or off: its name and hint, with the switch beside them. */
export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint: string;
  /** Null until it is known: the switch waits. */
  checked: boolean | null;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-[14px] font-medium">{label}</p>
        <p className="text-ink-2 text-[12px]">{hint}</p>
      </div>
      <Switch
        label={label}
        checked={checked ?? true}
        disabled={disabled || checked === null}
        onChange={onChange}
      />
    </div>
  );
}
