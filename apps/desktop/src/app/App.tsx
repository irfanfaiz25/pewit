import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OnboardingFlow } from '@/features/onboarding/OnboardingFlow';
import { useOnboarding } from '@/features/onboarding/useOnboarding';
import { AboutSection } from '@/features/settings/AboutSection';
import { AiAccessSection } from '@/features/settings/AiAccessSection';
import { ArchiveSection } from '@/features/settings/ArchiveSection';
import { BackupsSection } from '@/features/settings/BackupsSection';
import { CheckinSettingsSection } from '@/features/settings/CheckinSettingsSection';
import { DocsFolderSection } from '@/features/settings/DocsFolderSection';
import { GeneralSection } from '@/features/settings/GeneralSection';
import { RecentlyDeletedSection } from '@/features/settings/RecentlyDeletedSection';
import { AppearanceSection } from '@/features/settings/AppearanceSection';
import { SettingsLayout } from '@/features/settings/SettingsLayout';
import type { SettingsSection } from '@/features/settings/settingsSections';
import { SharedLinksSection } from '@/features/settings/SharedLinksSection';
import { ShortcutsSection } from '@/features/settings/ShortcutsSection';
import { useAppearanceSettings } from '@/features/settings/useAppearance';
import { useAgents } from '@/features/settings/useAgents';
import { useArchive } from '@/features/settings/useArchive';
import { useBackups } from '@/features/settings/useBackups';
import { CalendarSection } from '@/features/calendar/CalendarSection';
import { useCalendar } from '@/features/calendar/useCalendar';
import { MusicSection } from '@/features/music/MusicSection';
import { useMusic } from '@/features/music/useMusic';
import { UsageSection } from '@/features/usage/UsageSection';
import { useClaudeLink } from '@/features/usage/useClaudeLink';
import { useSources } from '@/features/usage/useSources';
import { useUsage } from '@/features/usage/useUsage';
import { useCheckinTemplates } from '@/features/settings/useCheckinTemplates';
import { useDocsFolder } from '@/features/settings/useDocsFolder';
import { useShares } from '@/features/share/useShares';
import { useSettings } from '@/features/settings/useSettings';
import { useTrash } from '@/features/settings/useTrash';
import { tauriAboutApi } from '@/lib/ipc/about';
import { tauriAgentsApi } from '@/lib/ipc/agents';
import { tauriUpdaterApi } from '@/lib/ipc/updater';
import { UpdateSection } from '@/features/settings/UpdateSection';
import { useUpdater } from '@/features/update/useUpdater';
import { tauriAppearanceApi } from '@/lib/ipc/appearance';
import { tauriArchiveApi } from '@/lib/ipc/archive';
import { tauriBackupsApi } from '@/lib/ipc/backups';
import { tauriCalendarApi } from '@/lib/ipc/calendar';
import { tauriUsageApi } from '@/lib/ipc/usage';
import { tauriDataApi } from '@/lib/ipc/data';
import { tauriDocsFolderApi } from '@/lib/ipc/docsFolder';
import { tauriMusicApi } from '@/lib/ipc/music';
import { tauriOnboardingApi } from '@/lib/ipc/onboarding';
import { tauriSettingsApi } from '@/lib/ipc/settings';
import { tauriShareApi } from '@/lib/ipc/share';
import { tauriTrashApi } from '@/lib/ipc/trash';

/** The Settings window: a sidebar of sections. */
export function App() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<SettingsSection>('general');
  const onboarding = useOnboarding(tauriOnboardingApi);
  // Leaving the setup (finished or skipped) shows Settings, even before the saved state is read again.
  const [leftSetup, setLeftSetup] = useState(false);
  const settings = useSettings(tauriSettingsApi);
  // Only for the dot on "About" while a newer version waits (D-141).
  const updates = useUpdater(tauriUpdaterApi).state;
  const appearance = useAppearanceSettings(tauriAppearanceApi);
  const docsFolder = useDocsFolder(tauriDocsFolderApi);
  const checkinTemplates = useCheckinTemplates(tauriDataApi);
  const backups = useBackups(tauriBackupsApi);
  const archive = useArchive(tauriArchiveApi);
  const trash = useTrash(tauriTrashApi);
  const shares = useShares(tauriShareApi);
  const agents = useAgents(tauriAgentsApi);
  const usage = useUsage(tauriUsageApi, { active: tab === 'usage', range: 'today' });
  const sources = useSources(tauriUsageApi, tab === 'usage' && usage.enabled === true);
  const claudeLink = useClaudeLink(
    tauriUsageApi,
    tab === 'usage' && usage.enabled !== null,
    usage.enabled,
  );
  const calendar = useCalendar(tauriCalendarApi, { active: tab === 'calendar', withEvents: false });
  const music = useMusic(tauriMusicApi, { withArt: false });
  // A link an agent asks for waits two minutes: a new request brings AI access forward so it is seen (D-097).
  const [askedSeen, setAskedSeen] = useState(0);
  const asked = agents.approvals.length;
  if (asked !== askedSeen) {
    setAskedSeen(asked);
    if (asked > askedSeen) setTab('ai');
  }

  const settingUp = onboarding.done === false && !leftSetup;

  return (
    <main className="mx-auto flex h-full max-w-[880px] flex-col gap-6 px-8 py-10">
      <header>
        <p className="text-ink-2 font-mono text-[11px] tracking-widest uppercase">
          {t('settings.badge')}
        </p>
        <h1 className="mt-2 font-serif text-[40px] leading-[44px] font-semibold tracking-tight">
          {t('app.name')}
        </h1>
        <p className="text-ink-2 mt-1 text-[14px]">{t('app.tagline')}</p>
      </header>

      {onboarding.done === null ? null : settingUp ? (
        <OnboardingFlow
          settings={settings}
          onboarding={onboarding}
          api={tauriDataApi}
          onLeave={() => setLeftSetup(true)}
        />
      ) : (
        <SettingsLayout
          active={tab}
          onChange={setTab}
          attention={
            updates?.available && !updates.skipped ? { about: t('update.available') } : undefined
          }
          status={{
            ai:
              agents.enabled === null
                ? undefined
                : agents.enabled
                  ? t('settings.status.aiOn', {
                      count: agents.agents.filter((a) => !a.revoked).length,
                    })
                  : t('settings.status.aiOff'),
          }}
          onReset={{
            general: () => {
              void settings.setPanelMode('auto');
              void settings.setTodoReminder(true);
              void settings.setIslandAlerts(true);
              if (settings.login?.available) void settings.setLaunchAtLogin(false);
            },
            appearance: () =>
              void appearance.change({
                theme: 'system',
                language: 'auto',
                markdownMarks: 'editing',
              }),
          }}
        >
          {tab === 'general' && (
            <GeneralSection settings={settings} musicOff={music.state?.prefs.enabled === false} />
          )}
          {tab === 'appearance' && <AppearanceSection appearance={appearance} />}
          {tab === 'checkin' && <CheckinSettingsSection checkins={checkinTemplates} />}
          {tab === 'music' && <MusicSection music={music} />}
          {tab === 'shortcuts' && <ShortcutsSection settings={settings} />}
          {tab === 'docs' && <DocsFolderSection folder={docsFolder} />}
          {tab === 'sharing' && <SharedLinksSection shares={shares} />}
          {tab === 'ai' && <AiAccessSection agents={agents} />}
          {tab === 'usage' && <UsageSection usage={usage} link={claudeLink} sources={sources} />}
          {tab === 'calendar' && <CalendarSection calendar={calendar} />}
          {tab === 'data' && (
            <>
              <BackupsSection backups={backups} />
              <RecentlyDeletedSection trash={trash} />
              <ArchiveSection archive={archive} />
            </>
          )}
          {tab === 'about' && (
            <>
              <UpdateSection api={tauriUpdaterApi} />
              <AboutSection api={tauriAboutApi} />
            </>
          )}
        </SettingsLayout>
      )}
    </main>
  );
}
