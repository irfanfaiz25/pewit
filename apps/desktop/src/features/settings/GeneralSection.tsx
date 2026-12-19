import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { MARKDOWN_MARKS } from '@/lib/editorPrefs';
import { LANGUAGE_PREFERENCES } from '@/lib/ipc/appearance';
import { PANEL_MODES, type PanelMode } from '@/lib/ipc/settings';
import { THEME_PREFERENCES } from '@/lib/theme';
import type { AppearanceSettings } from './useAppearance';
import type { Settings } from './useSettings';

interface GeneralSectionProps {
  settings: Settings;
  appearance: AppearanceSettings;
}

/** A setting with a few choices: its name and hint, then the choices on a row of their own. */
function ChoiceRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-[14px] font-medium">{label}</p>
        <p className="text-ink-2 text-[12px]">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/** Language, look, which panels to show, and opening at login. */
export function GeneralSection({ settings, appearance }: GeneralSectionProps) {
  const { t } = useTranslation();
  const { login, panelMode, error } = settings;
  // Every Mac can have the notch panel: without a hardware notch it is drawn as one at the top
  // center of the screen. Automatic still picks the sticky panel there.
  const modes: readonly PanelMode[] = PANEL_MODES;
  const current = appearance.appearance;

  return (
    <section aria-label={t('settings.tabs.general')} className="flex flex-col gap-4">
      <ChoiceRow label={t('settings.language.label')} hint={t('settings.language.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.language.label')}
            options={LANGUAGE_PREFERENCES}
            value={current.language}
            onChange={(language) => void appearance.change({ language })}
            renderOption={(language) => t(`settings.language.${language}`)}
          />
        )}
      </ChoiceRow>

      <ChoiceRow label={t('settings.theme.label')} hint={t('settings.theme.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.theme.label')}
            options={THEME_PREFERENCES}
            value={current.theme}
            onChange={(theme) => void appearance.change({ theme })}
            renderOption={(theme) => t(`theme.${theme}`)}
          />
        )}
      </ChoiceRow>
      <ChoiceRow label={t('settings.markdownMarks.label')} hint={t('settings.markdownMarks.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.markdownMarks.label')}
            options={MARKDOWN_MARKS}
            value={current.markdownMarks ?? 'editing'}
            onChange={(markdownMarks) => void appearance.change({ markdownMarks })}
            renderOption={(marks) => t(`settings.markdownMarks.${marks}`)}
          />
        )}
      </ChoiceRow>
      {appearance.failed && (
        <p role="alert" className="text-warning -mt-2 text-[12px]">
          {t('settings.appearanceFailed')}
        </p>
      )}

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
