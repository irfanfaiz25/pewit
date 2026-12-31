interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** A field for the password of an export. */
export function PasswordField({ label, value, onChange }: PasswordFieldProps) {
  return (
    <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-[12px]">
      {label}
      <input
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="bg-raised border-line text-ink h-8 min-w-0 rounded-md border px-2 text-[13px]"
      />
    </label>
  );
}
