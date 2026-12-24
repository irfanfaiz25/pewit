import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { Switch } from '@/components/ui/Switch';
import { moduleRows, moveModule, setModuleVisible, type ModuleId } from '@/features/island/modules';
import { DEFAULT_MODULES, type IslandModules } from '@/lib/ipc/islandModules';

interface PanelTabsSettingProps {
  /** The stored choice; `null` until it is known. */
  modules: IslandModules | null;
  onChange: (modules: IslandModules) => void;
  /** Tabs that are not in the panel whatever is chosen here, as their module is off; the words say where it is. */
  off?: Partial<Record<ModuleId, string>>;
}

/**
 * "Panel tabs" (D-116): which tabs the notch panel shows and in what order. Home is first and
 * always there. Each other tab can be hidden (nothing is deleted) and moved earlier or later.
 */
export function PanelTabsSetting({ modules, onChange, off = {} }: PanelTabsSettingProps) {
  const { t } = useTranslation();
  const pref = modules ?? DEFAULT_MODULES;
  const rows = moduleRows(pref);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-[14px] font-medium" id="panel-tabs-label">
          {t('settings.panelTabs.label')}
        </p>
        <p className="text-ink-2 text-[12px]">{t('settings.panelTabs.hint')}</p>
      </div>
      <ul aria-labelledby="panel-tabs-label" className="flex flex-col gap-1">
        {rows.map(({ module, visible }, at) => {
          const name = t(module.titleKey);
          const first = rows[at - 1]?.module.locked ?? true;
          const last = at === rows.length - 1;
          return (
            <li
              key={module.id}
              className="border-line flex items-center gap-2 rounded-lg border px-3 py-1.5"
            >
              <span className="flex-1 text-[13px]">
                {name}
                {off[module.id] && (
                  <span className="text-ink-2 ml-2 text-[12px]">{off[module.id]}</span>
                )}
              </span>
              {module.locked ? (
                <span className="text-ink-3 text-[12px]">{t('settings.panelTabs.always')}</span>
              ) : (
                <>
                  <IconButton
                    icon="chevronLeft"
                    size="sm"
                    label={t('settings.panelTabs.earlier', { name })}
                    disabled={modules === null || first}
                    onClick={() => onChange(moveModule(pref, module.id, -1))}
                  />
                  <IconButton
                    icon="chevronRight"
                    size="sm"
                    label={t('settings.panelTabs.later', { name })}
                    disabled={modules === null || last}
                    onClick={() => onChange(moveModule(pref, module.id, 1))}
                  />
                  <Switch
                    label={t('settings.panelTabs.show', { name })}
                    checked={visible}
                    disabled={modules === null}
                    onChange={(show) => onChange(setModuleVisible(pref, module.id, show))}
                  />
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
