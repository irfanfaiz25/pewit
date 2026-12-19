import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { AGENT_TOOLS, type AgentTool } from '@/lib/ipc/agents';
import { ACCESS_LEVELS, ADD_TOOLS, toolsOf, type AccessLevel } from './agentAccess';

interface AccessPickerProps {
  level: AccessLevel;
  custom: ReadonlySet<AgentTool>;
  onChange: (level: AccessLevel, custom: ReadonlySet<AgentTool>) => void;
}

/**
 * What an agent may do (D-101): Read only, Read and add, or a custom list of write tools. A line says what the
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
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">{t('settings.ai.toolsLegend')}</legend>
          {AGENT_TOOLS.map((tool) => (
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
      )}
      {level !== 'read' && tools.length === 0 && (
        <p className="text-ink-2 text-[12px]">{t('settings.ai.access.noneChosen')}</p>
      )}
      <p className="text-ink-2 text-[12px]">{t('settings.ai.toolsHint')}</p>
    </div>
  );
}
