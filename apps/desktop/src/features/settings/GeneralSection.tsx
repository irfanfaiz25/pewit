import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ChoiceRow } from './ChoiceRow';
import { Switch } from '@/components/ui/Switch';
import { PANEL_MODES, type PanelMode } from '@/lib/ipc/settings';
import type { Settings } from './useSettings';

interface GeneralSectionProps {
  settings: Settings;
}

/** Which panels to show, alerts, and opening at login. */
export function GeneralSection({ settings }: GeneralSectionProps) {
  const { t } = useTranslation();
  const { login, panelMode, error } = settings;
  // Every Mac can have the notch panel: without a hardware notch it is drawn as one at the top
  // center of the screen. Automatic still picks the sticky panel there.
  const modes: readonly PanelMode[] = PANEL_MODES;

  return (
    <section aria-label={t('settings.tabs.general')} className="flex flex-col gap-4">
      <ChoiceRow
        label={t('settings.panels.label')}
        hint={panelMode?.restartNeeded ? t('settings.panels.restart') : t('settings.panels.hint')}
      >
        {panelMode && (
          <SegmentedControl
            fill
            label={t('settings.panels.label')}
            options={modes}
            value={panelMode.mode}
            onChange={(mode) => void settings.setPanelMode(mode)}
            renderOption={(mode) => t(`settings.panels.${mode}`)}
          />
        )}
      </ChoiceRow>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.todoReminder.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.todoReminder.hint')}</p>
        </div>
        <Switch
          label={t('settings.todoReminder.label')}
          checked={settings.todoReminder ?? true}
          disabled={settings.todoReminder === null}
          onChange={(enabled) => void settings.setTodoReminder(enabled)}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.island.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.island.hint')}</p>
        </div>
        <Switch
          label={t('settings.island.label')}
          checked={settings.islandAlerts ?? true}
          disabled={settings.islandAlerts === null}
          onChange={(enabled) => void settings.setIslandAlerts(enabled)}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.islandStatus.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.islandStatus.hint')}</p>
        </div>
        <Switch
          label={t('settings.islandStatus.label')}
          checked={settings.islandStatus ?? true}
          disabled={settings.islandStatus === null}
          onChange={(enabled) => void settings.setIslandStatus(enabled)}
        />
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
