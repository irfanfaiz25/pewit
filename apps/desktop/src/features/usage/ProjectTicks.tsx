import { useTranslation } from 'react-i18next';
import { TickRow } from '@/components/ui/ticks/TickRow';
import type { UsageGroup } from '@/lib/ipc/usage';
import { tokensPerTick } from './codeWindows';
import { formatTokens } from './format';

const TICKS = 48;

interface ProjectTicksProps {
  /** The groups, largest first. */
  groups: readonly UsageGroup[];
  range: 'today' | 'week';
  label: string;
}

/** Tokens by project as rows of ticks (D-148). One tick is the same amount in every row, and the line below says it. */
export function ProjectTicks({ groups, range, label }: ProjectTicksProps) {
  const { t, i18n } = useTranslation();
  const perTick = tokensPerTick(groups[0]?.budgetTokens ?? 0, TICKS);
  return (
    <div className="shrink-0">
      <ul aria-label={label}>
        {groups.map((group) => (
          <li key={group.name} className="flex h-[25px] items-center gap-3 text-[13px]">
            <span className="w-[92px] shrink-0 truncate" title={group.name}>
              {group.name}
            </span>
            <span className="min-w-0 flex-1">
              <TickRow
                count={TICKS}
                share={group.budgetTokens / (perTick * TICKS)}
                tone="ember"
                height={13}
              />
            </span>
            <span className="figures w-16 shrink-0 text-right text-[12px] font-medium">
              {formatTokens(group.budgetTokens, i18n.language)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-ink-2 mt-0.5 pl-[104px] text-[12px]">
        {t(`code.bars.${range}`, { tokens: formatTokens(perTick, i18n.language) })}
      </p>
    </div>
  );
}
