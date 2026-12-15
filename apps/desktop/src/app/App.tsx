import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ArchiveSection } from '@/features/settings/ArchiveSection';
import { BackupsSection } from '@/features/settings/BackupsSection';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { useArchive } from '@/features/settings/useArchive';
import { useBackups } from '@/features/settings/useBackups';
import { useSettings } from '@/features/settings/useSettings';
import { tauriArchiveApi } from '@/lib/ipc/archive';
import { tauriBackupsApi } from '@/lib/ipc/backups';
import { tauriSettingsApi } from '@/lib/ipc/settings';
import { SUPPORTED_LANGUAGES, type Language } from '@/lib/i18n';
import { THEME_PREFERENCES, applyTheme, type ThemePreference } from '@/lib/theme';

interface SettingChoiceProps<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  renderOption: (option: T) => string;
}

/** A segmented control with its name shown beside it. */
function SettingChoice<T extends string>({ label, ...control }: SettingChoiceProps<T>) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-ink-2 text-[12px]">{label}</span>
      <SegmentedControl label={label} {...control} />
    </div>
  );
}

export function App() {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useState<ThemePreference>('system');
  const settings = useSettings(tauriSettingsApi);
  const backups = useBackups(tauriBackupsApi);
  const archive = useArchive(tauriArchiveApi);

  const changeTheme = (next: ThemePreference) => {
    setTheme(next);
    applyTheme(next);
  };

  return (
    <main className="mx-auto flex h-full max-w-[640px] flex-col gap-8 px-8 py-10">
      <header>
        <p className="text-ink-2 font-mono text-[11px] tracking-widest uppercase">
          {t('settings.badge')}
        </p>
        <h1 className="mt-2 font-serif text-[40px] leading-[44px] font-semibold tracking-tight">
          {t('app.name')}
        </h1>
        <p className="text-ink-2 mt-1 text-[14px]">{t('app.tagline')}</p>
      </header>

      <div className="flex flex-wrap items-center gap-6">
        <SettingChoice
          label={t('foundation.themeLabel')}
          options={THEME_PREFERENCES}
          value={theme}
          onChange={changeTheme}
          renderOption={(option) => t(`theme.${option}`)}
        />
        <SettingChoice<Language>
          label={t('foundation.languageLabel')}
          options={SUPPORTED_LANGUAGES}
          value={i18n.language as Language}
          onChange={(next) => void i18n.changeLanguage(next)}
          renderOption={(option) => t(`language.${option}`)}
        />
      </div>

      <SettingsSection settings={settings} />
      <BackupsSection backups={backups} />
      <ArchiveSection archive={archive} />
    </main>
  );
}
