import { useTranslation } from 'react-i18next';
import type { UsageSummary } from '@/lib/ipc/usage';
import { formatDuration, formatTokens } from './format';

/** The day's totals and the models that did the most. */
export function TodayStats({ summary }: { summary: UsageSummary }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const { total, cacheHitRatio } = summary;
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  const stats: [string, string][] = [
    ['messages', count(total.messages)],
    ['tokens', formatTokens(summary.budgetTokens, language)],
    ['cache', cacheHitRatio === null ? '–' : `${Math.round(cacheHitRatio * 100)}%`],
    ['toolSteps', count(total.toolSteps)],
    ['thinking', total.thinkingMs > 0 ? formatDuration(total.thinkingMs, language) : '–'],
    ['subAgents', count(total.subAgentMessages)],
  ];
  return (
    <div className="min-h-0 overflow-y-auto">
      <dl className="grid grid-cols-3 gap-x-6 gap-y-3">
        {stats.map(([key, value]) => (
          <div key={key} className="flex min-w-0 flex-col-reverse">
            <dt className="text-ink-2 truncate text-[12px]">{t(`code.stats.${key}`)}</dt>
            <dd className="figures truncate text-[17px] font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {summary.byModel.length > 0 && (
        <ul aria-label={t('code.stats.models')} className="mt-3">
          {summary.byModel.slice(0, 3).map((group) => (
            <li
              key={`${group.provider ?? ''}-${group.name}`}
              className="flex h-7 items-center justify-between gap-3 text-[13px]"
            >
              <span className="truncate">{group.name}</span>
              <span className="figures shrink-0 text-[12px] font-medium">
                {formatTokens(group.budgetTokens, language)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
