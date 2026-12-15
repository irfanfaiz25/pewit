import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { displayShortcut, shortcutFromKey } from './shortcut';

interface ShortcutFieldProps {
  shortcut: string | null;
  /** The accessible name of the field: what the shortcut does. */
  label: string;
  /** Saves the shortcut; resolves true when it was accepted. */
  onChange: (shortcut: string) => Promise<boolean>;
}

/** Shows the global shortcut; click it, then press the new combination. Esc cancels. */
export function ShortcutField({ shortcut, label, onChange }: ShortcutFieldProps) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        setRecording(false);
        return;
      }
      const next = shortcutFromKey(event);
      if (!next) return; // only modifiers so far
      setRecording(false);
      void onChange(next);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recording, onChange]);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => setRecording(!recording)}
      onBlur={() => setRecording(false)}
      className={`bg-sunken border-line min-w-[160px] rounded-md border px-3 py-1.5 text-center font-mono text-[13px] ${
        recording ? 'border-clay text-ink-2' : 'text-ink'
      }`}
    >
      {recording
        ? t('settings.shortcut.recording')
        : shortcut
          ? displayShortcut(shortcut)
          : t('settings.shortcut.none')}
    </button>
  );
}
