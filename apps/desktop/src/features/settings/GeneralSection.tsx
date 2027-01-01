import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { MARKDOWN_MARKS } from '@/lib/editorPrefs';
import { LANGUAGE_PREFERENCES } from '@/lib/ipc/appearance';
import { PANEL_MODES } from '@/lib/ipc/settings';
import { THEME_PREFERENCES } from '@/lib/theme';
import { ChoiceRow } from './ChoiceRow';
import { SettingsErrorLine } from './SettingsErrorLine';
import { SettingsGroup } from './SettingsGroup';
import { SwitchRow } from './SwitchRow';
import type { AppearanceSettings } from './useAppearance';
import type { Settings } from './useSettings';

interface GeneralSectionProps {
  settings: Settings;
  appearance: AppearanceSettings;
}

/** Language and look, which panels to show and opening at login, and how writing works (D-153). */
export function GeneralSection({ settings, appearance }: GeneralSectionProps) {
  const { t } = useTranslation();
  const { login, panelMode } = settings;
  const current = appearance.appearance;

  return (
    <section aria-label={t('settings.tabs.general')} className="flex flex-col gap-5">
      <SettingsGroup title={t('settings.groups.look')}>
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
      </SettingsGroup>

      <SettingsGroup title={t('settings.groups.start')}>
        {/* Every Mac can have the notch panel: without a hardware notch it is drawn as one at the
            top center of the screen. Automatic still picks the sticky panel there. */}
        <ChoiceRow
          label={t('settings.panels.label')}
          hint={panelMode?.restartNeeded ? t('settings.panels.restart') : t('settings.panels.hint')}
        >
          {panelMode && (
            <SegmentedControl
              fill
              label={t('settings.panels.label')}
              options={PANEL_MODES}
              value={panelMode.mode}
              onChange={(mode) => void settings.setPanelMode(mode)}
              renderOption={(mode) => t(`settings.panels.${mode}`)}
            />
          )}
        </ChoiceRow>

        <SwitchRow
          label={t('settings.login.label')}
          hint={login && !login.available ? t('settings.login.devBuild') : t('settings.login.hint')}
          checked={login?.enabled ?? false}
          disabled={!login?.available}
          onChange={(enabled) => void settings.setLaunchAtLogin(enabled)}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.groups.writing')}>
        <SwitchRow
          label={t('settings.todoReminder.label')}
          hint={t('settings.todoReminder.hint')}
          checked={settings.todoReminder}
          onChange={(enabled) => void settings.setTodoReminder(enabled)}
        />
        <SwitchRow
          label={t('settings.secretNotice.label')}
          hint={t('settings.secretNotice.hint')}
          checked={settings.secretNotice}
          onChange={(enabled) => void settings.setSecretNotice(enabled)}
        />
        <SwitchRow
          label={t('settings.secretAsk.label')}
          hint={t('settings.secretAsk.hint')}
          checked={settings.secretAsk}
          onChange={(enabled) => void settings.setSecretAsk(enabled)}
        />
        <ChoiceRow
          label={t('settings.markdownMarks.label')}
          hint={t('settings.markdownMarks.hint')}
        >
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
      </SettingsGroup>

      {appearance.failed && (
        <p role="alert" className="text-warning text-[12px]">
          {t('settings.appearanceFailed')}
        </p>
      )}
      <SettingsErrorLine error={settings.error} />
    </section>
  );
}
