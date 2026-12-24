import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ChoiceRow } from './ChoiceRow';
import { Switch } from '@/components/ui/Switch';
import { HOVER_DEFAULT, HOVER_STEPS_MS, type NotchHover } from '@/lib/ipc/notchHover';
import { PANEL_MODES, type PanelMode } from '@/lib/ipc/settings';
import type { MascotMode } from '@/lib/ipc/mascot';
import { NOTCH_STYLES, type NotchStyle } from '@/lib/ipc/notchStyle';
import { PanelTabsSetting } from './PanelTabsSetting';
import type { Settings } from './useSettings';

const HOVER_STEPS = HOVER_STEPS_MS.map(String);

/** The step shown for a stored wait: the nearest one (Rust may keep a value between two steps). */
function nearestStep(ms: number): string {
  const nearest = HOVER_STEPS_MS.reduce((best, step) =>
    Math.abs(step - ms) < Math.abs(best - ms) ? step : best,
  );
  return String(nearest);
}

interface GeneralSectionProps {
  settings: Settings;
  /** The music module is off, so its tab is not in the panel whatever is chosen here. */
  musicOff?: boolean;
}

/** The lapwing's choices, quietest first (D-125). */
const MASCOT_MODES: readonly MascotMode[] = ['off', 'calm', 'lively'];

/** Which panels to show, alerts, how the notch answers hover, and opening at login. */
export function GeneralSection({ settings, musicOff = false }: GeneralSectionProps) {
  const { t, i18n } = useTranslation();
  const { login, panelMode, error } = settings;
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

      {hoverRow('openMs', 'open')}
      {hoverRow('closeMs', 'close')}

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.swipe.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.swipe.hint')}</p>
        </div>
        <Switch
          label={t('settings.swipe.label')}
          checked={settings.notchSwipe ?? true}
          disabled={settings.notchSwipe === null}
          onChange={(enabled) => void settings.setNotchSwipe(enabled)}
        />
      </div>

      <PanelTabsSetting
        modules={settings.islandModules}
        onChange={(next) => void settings.setIslandModules(next)}
        off={musicOff ? { music: t('settings.panelTabs.musicOff') } : undefined}
      />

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
