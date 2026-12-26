import { useTranslation } from 'react-i18next';
import { KeyboardMap } from './KeyboardMap';
import { SettingsErrorLine } from './SettingsErrorLine';
import { ShortcutField } from './ShortcutField';
import { SwitchRow } from './SwitchRow';
import type { Settings } from './useSettings';

interface ShortcutRowProps {
  name: 'shortcut' | 'capture' | 'newNote' | 'finding';
  shortcut: string | null;
  active: boolean | null;
  onChange: (shortcut: string) => Promise<boolean>;
  canBeOff?: boolean;
}

/** One global shortcut: what it does, its keys, and a line when it does not work. */
function ShortcutRow({ name, shortcut, active, onChange, canBeOff = false }: ShortcutRowProps) {
  const { t } = useTranslation();
  const label = t(`settings.${name}.label`);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-medium">{label}</p>
          <p className="text-ink-2 text-[12px]">{t(`settings.${name}.hint`)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {canBeOff && shortcut && (
            <button
              type="button"
              aria-label={t('settings.shortcut.turnOffNamed', { name: label })}
              onClick={() => void onChange('')}
              className="text-ink-2 hover:text-ink text-[12px]"
            >
              {t('settings.shortcut.turnOff')}
            </button>
          )}
          <ShortcutField shortcut={shortcut} label={label} onChange={onChange} />
        </div>
      </div>
      {active === false && (
        <p role="alert" className="text-warning mt-2 text-[12px]">
          {t('settings.shortcut.inactive')}
        </p>
      )}
    </div>
  );
}

/** The global shortcuts, whether a capture copies what it read, and the list of every key. */
export function ShortcutsSection({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  return (
    <section aria-label={t('settings.tabs.shortcuts')} className="flex flex-col gap-4">
      <ShortcutRow
        name="shortcut"
        shortcut={settings.shortcut}
        active={settings.shortcutActive}
        onChange={settings.setShortcut}
      />
      <ShortcutRow
        name="newNote"
        shortcut={settings.newNoteShortcut}
        active={settings.newNoteShortcutActive}
        onChange={settings.setNewNoteShortcut}
        canBeOff
      />
      <ShortcutRow
        name="finding"
        shortcut={settings.findingShortcut}
        active={settings.findingShortcutActive}
        onChange={settings.setFindingShortcut}
        canBeOff
      />
      <ShortcutRow
        name="capture"
        shortcut={settings.captureShortcut}
        active={settings.captureShortcutActive}
        onChange={settings.setCaptureShortcut}
      />
      <SwitchRow
        label={t('settings.autoCopy.label')}
        hint={t('settings.autoCopy.hint')}
        checked={settings.autoCopy}
        onChange={(enabled) => void settings.setAutoCopy(enabled)}
      />
      <SettingsErrorLine error={settings.error} />
      <KeyboardMap />
    </section>
  );
}
