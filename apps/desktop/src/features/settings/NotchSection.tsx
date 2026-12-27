import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { HOVER_DEFAULT, HOVER_STEPS_MS, type NotchHover } from '@/lib/ipc/notchHover';
import type { MascotMode } from '@/lib/ipc/mascot';
import { NOTCH_BACKGROUNDS, type NotchBackground } from '@/lib/ipc/notchGlass';
import { NOTCH_STYLES, type NotchStyle } from '@/lib/ipc/notchStyle';
import { ChoiceRow } from './ChoiceRow';
import { PanelTabsSetting } from './PanelTabsSetting';
import { SettingsErrorLine } from './SettingsErrorLine';
import { SettingsGroup } from './SettingsGroup';
import { SwitchRow } from './SwitchRow';
import type { Settings } from './useSettings';

const HOVER_STEPS = HOVER_STEPS_MS.map(String);

/** The step shown for a stored wait: the nearest one (Rust may keep a value between two steps). */
function nearestStep(ms: number): string {
  const nearest = HOVER_STEPS_MS.reduce((best, step) =>
    Math.abs(step - ms) < Math.abs(best - ms) ? step : best,
  );
  return String(nearest);
}

/** The lapwing's choices, quietest first (D-125). */
const MASCOT_MODES: readonly MascotMode[] = ['off', 'calm', 'lively'];

interface NotchSectionProps {
  settings: Settings;
  /** The music module is off, so its tab is not in the panel whatever is chosen here. */
  musicOff?: boolean;
  prayerOff?: boolean;
}

/** The notch: what it shows, how it opens and closes, and the tabs of its panel (D-153). */
export function NotchSection({ settings, musicOff = false, prayerOff = false }: NotchSectionProps) {
  const { t, i18n } = useTranslation();
  const { panelMode } = settings;
  const hover = settings.notchHover ?? HOVER_DEFAULT;
  const seconds = (step: string) =>
    t('settings.hover.seconds', {
      value: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
        Number(step) / 1000,
      ),
    });
  const hoverRow = (key: keyof NotchHover, name: 'open' | 'close') => (
    <ChoiceRow label={t(`settings.hover.${name}.label`)} hint={t(`settings.hover.${name}.hint`)}>
      {settings.notchHover && (
        <SegmentedControl
          fill
          label={t(`settings.hover.${name}.label`)}
          options={HOVER_STEPS}
          value={nearestStep(hover[key])}
          onChange={(step) => void settings.setNotchHover({ ...hover, [key]: Number(step) })}
          renderOption={seconds}
        />
      )}
    </ChoiceRow>
  );

  return (
    <section aria-label={t('settings.tabs.notch')} className="flex flex-col gap-5">
      <SettingsGroup title={t('settings.groups.notchShows')}>
        {/* Only a Mac without a hardware notch has a choice: the notch of the others is the real one (D-137). */}
        {panelMode && !panelMode.hasNotch && settings.notchStyle && (
          <ChoiceRow label={t('settings.notchStyle.label')} hint={t('settings.notchStyle.hint')}>
            <SegmentedControl<NotchStyle>
              fill
              label={t('settings.notchStyle.label')}
              options={NOTCH_STYLES}
              value={settings.notchStyle}
              onChange={(style) => void settings.setNotchStyle(style)}
              renderOption={(style) => t(`settings.notchStyle.${style}`)}
            />
          </ChoiceRow>
        )}

        <SwitchRow
          label={t('settings.island.label')}
          hint={t('settings.island.hint')}
          checked={settings.islandAlerts}
          onChange={(enabled) => void settings.setIslandAlerts(enabled)}
        />
        <SwitchRow
          label={t('settings.islandStatus.label')}
          hint={t('settings.islandStatus.hint')}
          checked={settings.islandStatus}
          onChange={(enabled) => void settings.setIslandStatus(enabled)}
        />
        <ChoiceRow label={t('settings.mascot.label')} hint={t('settings.mascot.hint')}>
          {settings.islandMascot && (
            <SegmentedControl<MascotMode>
              fill
              label={t('settings.mascot.label')}
              options={MASCOT_MODES}
              value={settings.islandMascot}
              onChange={(mode) => void settings.setIslandMascot(mode)}
              renderOption={(mode) => t(`settings.mascot.${mode}`)}
            />
          )}
          {settings.islandMascot && settings.islandMascot !== 'off' && (
            <button
              type="button"
              className="bg-raised border-line text-ink h-8 self-start rounded-md border px-3 text-[12px] font-semibold"
              onClick={() => void settings.previewMascot()}
            >
              {t('settings.mascot.preview')}
            </button>
          )}
        </ChoiceRow>
      </SettingsGroup>

      <SettingsGroup title={t('settings.groups.notchOpens')}>
        {hoverRow('openMs', 'open')}
        {hoverRow('closeMs', 'close')}
        <SwitchRow
          label={t('settings.swipe.label')}
          hint={t('settings.swipe.hint')}
          checked={settings.notchSwipe}
          onChange={(enabled) => void settings.setNotchSwipe(enabled)}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.groups.notchPanel')}>
        <ChoiceRow
          label={t('settings.notchBackground.label')}
          hint={t('settings.notchBackground.hint')}
        >
          {settings.notchBackground && (
            <SegmentedControl<NotchBackground>
              fill
              label={t('settings.notchBackground.label')}
              options={NOTCH_BACKGROUNDS}
              value={settings.notchBackground}
              onChange={(background) => void settings.setNotchBackground(background)}
              renderOption={(background) => t(`settings.notchBackground.${background}`)}
            />
          )}
        </ChoiceRow>
        <PanelTabsSetting
          modules={settings.islandModules}
          onChange={(next) => void settings.setIslandModules(next)}
          off={{
            findings: t('settings.panelTabs.findingsLater'),
            ...(prayerOff ? { prayer: t('settings.panelTabs.prayerOff') } : {}),
            ...(musicOff ? { music: t('settings.panelTabs.musicOff') } : {}),
          }}
        />
      </SettingsGroup>

      <SettingsErrorLine error={settings.error} />
    </section>
  );
}
