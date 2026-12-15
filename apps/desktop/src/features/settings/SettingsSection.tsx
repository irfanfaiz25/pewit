import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { PANEL_MODES, type PanelMode } from '@/lib/ipc/settings';
import type { Settings } from './useSettings';
import { ShortcutField } from './ShortcutField';

/** The settings of the app: the global shortcut and launching at login. */
export function SettingsSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const { login, panelMode, error } = settings;
  // Without a notch there is nothing to choose between: the sticky panel is the only one.
  const modes: readonly PanelMode[] = panelMode?.hasNotch ? PANEL_MODES : ['auto', 'sticky'];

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.panels.label')}</p>
          <p className="text-ink-2 text-[12px]">
            {panelMode?.restartNeeded ? t('settings.panels.restart') : t('settings.panels.hint')}
          </p>
        </div>
        {panelMode && (
          <SegmentedControl
            label={t('settings.panels.label')}
            options={modes}
            value={panelMode.mode}
            onChange={(mode) => void settings.setPanelMode(mode)}
            renderOption={(mode) => t(`settings.panels.${mode}`)}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.login.label')}</p>
          <p className="text-ink-2 text-[12px]">
            {login && !login.available ? t('settings.login.devBuild') : t('settings.login.hint')}
          </p>
        </div>
        <Switch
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
