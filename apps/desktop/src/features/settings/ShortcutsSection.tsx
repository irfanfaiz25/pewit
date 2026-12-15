import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import type { Settings } from './useSettings';
import { KeyboardMap } from './KeyboardMap';
import { ShortcutField } from './ShortcutField';

/** The two global shortcuts and whether a capture copies what it read. */
export function ShortcutsSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const { error } = settings;

  return (
    <section aria-label={t('settings.tabs.shortcuts')} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.shortcut.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.shortcut.hint')}</p>
        </div>
        <ShortcutField
          shortcut={settings.shortcut}
          label={t('settings.shortcut.label')}
          onChange={settings.setShortcut}
        />
      </div>
      {settings.shortcutActive === false && (
        <p role="alert" className="text-warning -mt-2 text-[12px]">
          {t('settings.shortcut.inactive')}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.capture.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.capture.hint')}</p>
        </div>
        <ShortcutField
          shortcut={settings.captureShortcut}
          label={t('settings.capture.label')}
          onChange={settings.setCaptureShortcut}
        />
      </div>
      {settings.captureShortcutActive === false && (
        <p role="alert" className="text-warning -mt-2 text-[12px]">
          {t('settings.shortcut.inactive')}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.autoCopy.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.autoCopy.hint')}</p>
        </div>
        <Switch
          label={t('settings.autoCopy.label')}
          checked={settings.autoCopy ?? true}
          disabled={settings.autoCopy === null}
          onChange={(enabled) => void settings.setAutoCopy(enabled)}
        />
      </div>

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.errors.${error}`) : ''}
      </p>
      <KeyboardMap />
    </section>
  );
}
