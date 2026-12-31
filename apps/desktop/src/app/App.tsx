import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OnboardingFlow } from '@/features/onboarding/OnboardingFlow';
import { useOnboarding } from '@/features/onboarding/useOnboarding';
import { AboutSection } from '@/features/settings/AboutSection';
import { AiAccessSection } from '@/features/settings/AiAccessSection';
import { ArchiveSection } from '@/features/settings/ArchiveSection';
import { BackupsSection } from '@/features/settings/BackupsSection';
import { CheckinSettingsSection } from '@/features/settings/CheckinSettingsSection';
import { DocsFolderSection } from '@/features/settings/DocsFolderSection';
import { FindingPicturesSection } from '@/features/settings/FindingPicturesSection';
import { GeneralSection } from '@/features/settings/GeneralSection';
import { RecentlyDeletedSection } from '@/features/settings/RecentlyDeletedSection';
import { NotchSection } from '@/features/settings/NotchSection';
import { SettingsLayout } from '@/features/settings/SettingsLayout';
import { sectionOf, type SettingsSection } from '@/features/settings/settingsSections';
import { SharedLinksSection } from '@/features/settings/SharedLinksSection';
import { ShortcutsSection } from '@/features/settings/ShortcutsSection';
import { useAppearanceSettings } from '@/features/settings/useAppearance';
import { useAgents } from '@/features/settings/useAgents';
import { useArchive } from '@/features/settings/useArchive';
import { useBackups } from '@/features/settings/useBackups';
import { CalendarSection } from '@/features/calendar/CalendarSection';
import { useCalendar } from '@/features/calendar/useCalendar';
import { PrayerSection } from '@/features/prayer/PrayerSection';
import { usePrayer } from '@/features/prayer/usePrayer';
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
import { DEFAULT_MODULES } from '@/lib/ipc/islandModules';
import { HOVER_DEFAULT } from '@/lib/ipc/notchHover';
import { tauriMusicApi } from '@/lib/ipc/music';
import { tauriPrayerApi } from '@/lib/ipc/prayer';
import { tauriOnboardingApi } from '@/lib/ipc/onboarding';
import { tauriSettingsApi } from '@/lib/ipc/settings';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { tauriShareApi } from '@/lib/ipc/share';
import { tauriTrashApi } from '@/lib/ipc/trash';

/** The Settings window: a sidebar of sections. */
export function App() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<SettingsSection>(
    () => sectionOf(new URLSearchParams(window.location.search).get('section')) ?? 'general',
  );
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void tauriSettingsWindowApi
      .onSection((name) => setTab((now) => sectionOf(name) ?? now))
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, []);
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
  const calendar = useCalendar(tauriCalendarApi, {
    active: tab === 'calendar' || tab === 'prayer',
    withEvents: false,
  });
  const music = useMusic(tauriMusicApi, { withArt: false });
  const prayer = usePrayer(tauriPrayerApi, { active: tab === 'prayer' });
  // A link an agent asks for waits two minutes: a new request brings AI access forward so it is seen (D-097).
  const [askedSeen, setAskedSeen] = useState(0);
  const asked = agents.approvals.length;
  if (asked !== askedSeen) {
    setAskedSeen(asked);
    if (asked > askedSeen) setTab('ai');
  }

  const settingUp = onboarding.done === false && !leftSetup;

  return (
    <main
      className={`mx-auto flex h-full flex-col px-8 ${settingUp ? 'max-w-[624px] overflow-y-auto py-12' : 'max-w-[880px] py-6'}`}
    >
      {/* The window's own title says "Pewit" already, so Settings starts with its sections (U-025). */}
      {!settingUp && <h1 className="sr-only">{t('settings.badge')}</h1>}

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
              if (settings.login?.available) void settings.setLaunchAtLogin(false);
              void appearance.change({
                theme: 'system',
                language: 'auto',
                markdownMarks: 'editing',
              });
            },
            notch: () => {
              void settings.setNotchBackground('glass');
              void settings.setNotchStyle('floating');
              void settings.setIslandAlerts(true);
              void settings.setIslandStatus(true);
              void settings.setIslandMascot('calm');
              void settings.setNotchHover(HOVER_DEFAULT);
              void settings.setNotchSwipe(true);
              void settings.setIslandModules(DEFAULT_MODULES);
            },
          }}
        >
          {tab === 'general' && <GeneralSection settings={settings} appearance={appearance} />}
          {tab === 'notch' && (
            <NotchSection
              settings={settings}
              musicOff={music.state?.prefs.enabled === false}
              prayerOff={prayer.state !== null && prayer.state.place === null}
            />
          )}
          {tab === 'checkin' && <CheckinSettingsSection checkins={checkinTemplates} />}
          {tab === 'prayer' && (
            <PrayerSection
              prayer={prayer}
              api={tauriPrayerApi}
              hasCalendar={calendar.state?.enabled === true && calendar.state.access === 'granted'}
            />
          )}
          {tab === 'music' && <MusicSection music={music} />}
          {tab === 'shortcuts' && <ShortcutsSection settings={settings} />}
          {tab === 'sharing' && <SharedLinksSection shares={shares} />}
          {tab === 'ai' && <AiAccessSection agents={agents} />}
          {tab === 'usage' && <UsageSection usage={usage} link={claudeLink} sources={sources} />}
          {tab === 'calendar' && <CalendarSection calendar={calendar} />}
          {tab === 'data' && (
            <>
              <DocsFolderSection folder={docsFolder} />
              <FindingPicturesSection api={tauriSettingsApi} />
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
