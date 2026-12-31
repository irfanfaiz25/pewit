import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { AgentTool } from '@/lib/ipc/agents';
import { ACCESS_LEVELS, ADD_TOOLS, TOOL_GROUPS, toolsOf, type AccessLevel } from './agentAccess';

interface AccessPickerProps {
  level: AccessLevel;
  custom: ReadonlySet<AgentTool>;
  onChange: (level: AccessLevel, custom: ReadonlySet<AgentTool>) => void;
}

/**
 * What an agent may do (D-101): Read only, Read and add, or a choice of tools in groups (D-211). A line says what the
 * choice means, so no one has to find out later by an agent being refused.
 */
export function AccessPicker({ level, custom, onChange }: AccessPickerProps) {
  const { t } = useTranslation();
  const tools = toolsOf(level, custom);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ink-2 text-[12px]">{t('settings.ai.access.legend')}</p>
      <SegmentedControl
        fill
        label={t('settings.ai.access.legend')}
        options={ACCESS_LEVELS}
        value={level}
        onChange={(next) =>
          // Switching to Custom starts from what the person had chosen, so nothing is lost.
          onChange(next, next === 'custom' && custom.size === 0 ? new Set(ADD_TOOLS) : custom)
        }
        renderOption={(option) => t(`settings.ai.access.${option}`)}
      />
      <p className="text-ink-2 text-[12px]">{t(`settings.ai.access.${level}Hint`)}</p>
      {level === 'custom' && (
        <div className="flex flex-col gap-3">
          {TOOL_GROUPS.map((group) => (
            <fieldset key={group.id} className="flex flex-col gap-1">
              <legend className="mb-1 text-[12px] font-semibold">
                {t(`settings.ai.groups.${group.id}.name`)}
              </legend>
              <p className="text-ink-2 text-[12px]">{t(`settings.ai.groups.${group.id}.reads`)}</p>
              {group.tools.map((tool) => (
                <label key={tool} className="flex items-center gap-2 text-[13px]">
                  <Checkbox
                    label={t(`settings.ai.tools.${tool}`)}
                    checked={custom.has(tool)}
                    onChange={(on) => {
                      const next = new Set(custom);
                      if (on) next.add(tool);
                      else next.delete(tool);
                      onChange(level, next);
                    }}
                  />
                  <span aria-hidden="true">{t(`settings.ai.tools.${tool}`)}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {level !== 'read' && tools.length === 0 && (
        <p className="text-ink-2 text-[12px]">{t('settings.ai.access.noneChosen')}</p>
      )}
      <p className="text-ink-2 text-[12px]">{t('settings.ai.toolsHint')}</p>
    </div>
  );
}
