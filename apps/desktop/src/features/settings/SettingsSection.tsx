import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import type { Settings } from './useSettings';
import { ShortcutField } from './ShortcutField';

/** The settings of the app: the global shortcut and launching at login. */
export function SettingsSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const { login, error } = settings;

  return (
    <section aria-labelledby="settings-title" className="flex flex-col gap-4">
      <h2 id="settings-title" className="font-serif text-[28px] leading-8 italic">
        {t('settings.title')}
      </h2>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.shortcut.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.shortcut.hint')}</p>
        </div>
        <ShortcutField shortcut={settings.shortcut} onChange={settings.setShortcut} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.login.label')}</p>
          <p className="text-ink-2 text-[12px]">
            {login && !login.available ? t('settings.login.devBuild') : t('settings.login.hint')}
          </p>
        </div>
        <Checkbox
          label={t('settings.login.label')}
          checked={login?.enabled ?? false}
          disabled={!login?.available}
          onChange={(enabled) => void settings.setLaunchAtLogin(enabled)}
        />
      </div>

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.errors.${error}`) : ''}
      </p>
    </section>
  );
}
