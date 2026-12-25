import { useTranslation } from 'react-i18next';
import type { SettingsErrorCode } from '@/lib/ipc/settings';

/** Says what could not be saved, at the end of a section. It keeps its line, so nothing jumps. */
export function SettingsErrorLine({ error }: { error: SettingsErrorCode | null }) {
  const { t } = useTranslation();
  return (
    <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
      {error ? t(`settings.errors.${error}`) : ''}
    </p>
  );
}
