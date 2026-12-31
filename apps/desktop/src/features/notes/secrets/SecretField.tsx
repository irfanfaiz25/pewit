import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface SecretFieldProps {
  /** The field keeps what was typed until this is done; the owner closes it then. */
  onSave: (value: string) => Promise<void>;
  onCancel: () => void;
}

/** Types a secret that never stands in the note: "Make secret" without a selection. */
export function SecretField({ onSave, onCancel }: SecretFieldProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="flex min-w-0 items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim() || saving) return;
        setSaving(true);
        void onSave(value.trim()).finally(() => setSaving(false));
      }}
    >
      <input
        // The person just asked for this field.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          // Leaves the field, not the note.
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }}
        aria-label={t('notes.secret.field')}
        placeholder={t('notes.secret.field')}
        className="bg-sunken text-ink placeholder:text-ink-3 h-7 min-w-0 flex-1 rounded-md px-2 text-[13px]"
      />
      <button
        type="submit"
        disabled={!value.trim() || saving}
        className="text-clay-text h-7 shrink-0 px-1.5 text-[12px] font-semibold disabled:opacity-50"
      >
        {t('notes.secret.insert')}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="text-ink-2 hover:text-ink h-7 shrink-0 px-1.5 text-[12px]"
      >
        {t('notes.private.cancel')}
      </button>
    </form>
  );
}
