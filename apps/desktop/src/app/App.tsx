import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AboutSection } from '@/features/settings/AboutSection';
import { ArchiveSection } from '@/features/settings/ArchiveSection';
import { BackupsSection } from '@/features/settings/BackupsSection';
import { DocsFolderSection } from '@/features/settings/DocsFolderSection';
import { GeneralSection } from '@/features/settings/GeneralSection';
import { SettingsTabs, type SettingsTab } from '@/features/settings/SettingsTabs';
import { ShortcutsSection } from '@/features/settings/ShortcutsSection';
import { useAppearanceSettings } from '@/features/settings/useAppearance';
import { useArchive } from '@/features/settings/useArchive';
import { useBackups } from '@/features/settings/useBackups';
import { useDocsFolder } from '@/features/settings/useDocsFolder';
import { useSettings } from '@/features/settings/useSettings';
import { tauriAboutApi } from '@/lib/ipc/about';
import { tauriAppearanceApi } from '@/lib/ipc/appearance';
import { tauriArchiveApi } from '@/lib/ipc/archive';
import { tauriBackupsApi } from '@/lib/ipc/backups';
import { tauriDocsFolderApi } from '@/lib/ipc/docsFolder';
import { tauriSettingsApi } from '@/lib/ipc/settings';

/** The Settings window: its sections are tabs. */
export function App() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<SettingsTab>('general');
  const settings = useSettings(tauriSettingsApi);
  const appearance = useAppearanceSettings(tauriAppearanceApi);
  const docsFolder = useDocsFolder(tauriDocsFolderApi);
  const backups = useBackups(tauriBackupsApi);
  const archive = useArchive(tauriArchiveApi);

  return (
    <main className="mx-auto flex h-full max-w-[640px] flex-col gap-6 px-8 py-10">
      <header>
        <p className="text-ink-2 font-mono text-[11px] tracking-widest uppercase">
          {t('settings.badge')}
        </p>
        <h1 className="mt-2 font-serif text-[40px] leading-[44px] font-semibold tracking-tight">
          {t('app.name')}
        </h1>
        <p className="text-ink-2 mt-1 text-[14px]">{t('app.tagline')}</p>
      </header>

      <SettingsTabs active={tab} onChange={setTab}>
        {tab === 'general' && <GeneralSection settings={settings} appearance={appearance} />}
        {tab === 'shortcuts' && <ShortcutsSection settings={settings} />}
        {tab === 'docs' && <DocsFolderSection folder={docsFolder} />}
        {tab === 'data' && (
          <>
            <BackupsSection backups={backups} />
            <ArchiveSection archive={archive} />
          </>
        )}
        {tab === 'about' && <AboutSection api={tauriAboutApi} />}
      </SettingsTabs>
    </main>
  );
}
