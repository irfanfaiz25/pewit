import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import { formatTokens, parseTokens, timeAgo } from './format';
import type { ClaudeLink } from './useClaudeLink';
import type { Sources } from './useSources';
import type { UsageSessionView } from '@/lib/ipc/generated/UsageSessionView';
import type { UsageSummary } from '@/lib/ipc/generated/UsageSummary';
import type { Usage } from './useUsage';

interface UsageSectionProps {
  usage: Usage;
  link: ClaudeLink;
  sources: Sources;
}

const field =
  'bg-raised border-line text-ink h-8 w-36 rounded-md border px-2 text-[13px] aria-[invalid=true]:border-red-500';
const button =
  'bg-raised border-line text-ink h-8 shrink-0 rounded-md border px-3 text-[12px] disabled:opacity-50';

/**
 * Settings → Agent usage (Phase 17D, D-117): the switch (off by default; turning it off deletes what was stored), what
 * is read and what is not, the person's own budgets for the 5 hour and 7 day windows, and "read again from scratch".
 */
export function UsageSection({ usage, link, sources }: UsageSectionProps) {
  const { t, i18n } = useTranslation();
  const ids = [useId(), useId()];
  const { enabled, status, budgets, busy } = usage;
  // The text being typed; null while it shows the saved budget.
  const [draft, setDraft] = useState<{ five: string; seven: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);

  const five = draft?.five ?? (budgets.fiveHour > 0 ? String(budgets.fiveHour) : '');
  const seven = draft?.seven ?? (budgets.sevenDay > 0 ? String(budgets.sevenDay) : '');
  const parsedFive = parseTokens(five);
  const parsedSeven = parseTokens(seven);
  const valid = parsedFive !== null && parsedSeven !== null;
  const changed = draft !== null;
  // Pewit's line is still in Claude Code's settings while usage is off (it was edited, or left by an earlier version).
  const leftover = enabled === false && (link.view?.state === 'on' || link.view?.state === 'stale');

  const save = async () => {
    if (parsedFive === null || parsedSeven === null) return;
    if (await usage.setBudgets({ fiveHour: parsedFive, sevenDay: parsedSeven })) setDraft(null);
  };

  return (
    <section aria-labelledby="usage-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="usage-title" className="text-[14px] font-medium">
            {t('settings.usage.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.usage.hint')}</p>
        </div>
        <Switch
          label={t('settings.usage.switch')}
          checked={enabled === true}
          disabled={enabled === null || busy}
          onChange={(next) => void usage.setEnabled(next)}
        />
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.usage.privacy')}</p>

      {leftover && <ExactLimits link={link} adding={false} setAdding={setAdding} leftover />}

      {enabled === true && (
        <>
          {status && (
            <p role="status" className="text-ink-2 text-[12px]">
              {status.reading
                ? t('settings.usage.reading')
                : t('settings.usage.status', {
                    sessions: status.sessions,
                    files: status.files,
                    time: status.lastReadAt
                      ? timeAgo(status.lastReadAt, usage.now, i18n.language)
                      : '–',
                  })}
            </p>
          )}
          {status?.denied && (
            <p role="alert" className="text-[12px] text-red-600">
              {t('settings.usage.denied')}
            </p>
          )}

          <ExactLimits link={link} adding={adding} setAdding={setAdding} />

          <SourcesBlock sources={sources} sessions={usage.sessions} summary={usage.summary} />

          <fieldset className="flex flex-col gap-2">
            <legend className="text-[13px] font-medium">{t('settings.usage.budget')}</legend>
            <p className="text-ink-2 text-[12px]">{t('settings.usage.budgetHint')}</p>
            <div className="flex flex-wrap items-end gap-3">
              <label htmlFor={ids[0]} className="flex flex-col gap-1 text-[12px]">
                {t('settings.usage.fiveHour')}
                <input
                  id={ids[0]}
                  inputMode="text"
                  value={five}
                  placeholder="500k"
                  aria-invalid={parsedFive === null}
                  onChange={(event) => setDraft({ five: event.target.value, seven })}
                  className={field}
                />
              </label>
              <label htmlFor={ids[1]} className="flex flex-col gap-1 text-[12px]">
                {t('settings.usage.sevenDay')}
                <input
                  id={ids[1]}
                  inputMode="text"
                  value={seven}
                  placeholder="5M"
                  aria-invalid={parsedSeven === null}
                  onChange={(event) => setDraft({ five, seven: event.target.value })}
                  className={field}
                />
              </label>
              <button
                type="button"
                disabled={!changed || !valid || busy}
                onClick={() => void save()}
                className={button}
              >
                {t('settings.usage.save')}
              </button>
            </div>
            {!valid && (
              <p role="alert" className="text-[12px] text-red-600">
                {t('settings.usage.invalid')}
              </p>
            )}
            {!changed && budgets.fiveHour + budgets.sevenDay > 0 && (
              <p className="text-ink-2 text-[12px]">
                {t('settings.usage.saved', {
                  five: formatTokens(budgets.fiveHour),
                  seven: formatTokens(budgets.sevenDay),
                })}
              </p>
            )}
          </fieldset>

          <div className="flex flex-col gap-2">
            <h4 className="text-[13px] font-medium">{t('settings.usage.rescan')}</h4>
            <p className="text-ink-2 text-[12px]">{t('settings.usage.rescanHint')}</p>
            {confirming ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className={button}
                  onClick={() => {
                    setConfirming(false);
                    void usage.rescan();
                  }}
                >
                  {t('settings.usage.rescanConfirm')}
                </button>
                <button type="button" className={button} onClick={() => setConfirming(false)}>
                  {t('settings.usage.cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                className={`${button} self-start`}
                onClick={() => setConfirming(true)}
              >
                {t('settings.usage.rescanButton')}
              </button>
            )}
          </div>
        </>
      )}
      {usage.failed && (
        <p role="alert" className="text-[12px] text-red-600">
          {t('settings.usage.failed')}
        </p>
      )}
    </section>
  );
}

/**
 * "Exact limits from Claude Code" (D-120): the plan's real 5 hour and weekly limits, as Claude Code reports them. It
 * needs one entry in Claude Code's settings, so turning it on shows that line first and nothing is written until the
 * person confirms. A status line of their own is never touched.
 */
function ExactLimits({
  link,
  adding,
  setAdding,
  leftover = false,
}: {
  link: ClaudeLink;
  adding: boolean;
  setAdding: (adding: boolean) => void;
  /** Agent usage is off, so the line has no use any more. */
  leftover?: boolean;
}) {
  const { t } = useTranslation();
  const { view } = link;
  const on = view?.state === 'on' || view?.state === 'stale';
  const blocked =
    view?.state === 'other' || view?.state === 'unreadable' || view?.state === 'unavailable';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h4 className="text-[13px] font-medium">{t('settings.usage.exact.label')}</h4>
          <p className="text-ink-2 text-[12px]">{t('settings.usage.exact.hint')}</p>
        </div>
        <Switch
          label={t('settings.usage.exact.switch')}
          checked={on}
          disabled={view === null || blocked || link.busy}
          onChange={(next) => {
            if (next) setAdding(true);
            else void link.set(false);
          }}
        />
      </div>
      {adding && view && !on && (
        <div className="bg-card border-line flex flex-col gap-2 rounded-lg border p-3 text-[12px]">
          <p>{t('settings.usage.exact.confirm', { path: view.settingsPath })}</p>
          <code className="bg-sunken block overflow-x-auto rounded-md px-2 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
            {view.line}
          </code>
          <p className="text-ink-2">
            {t('settings.usage.exact.safe', { backup: view.backupPath })}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={link.busy}
              className={button}
              onClick={() => {
                setAdding(false);
                void link.set(true);
              }}
            >
              {t('settings.usage.exact.add')}
            </button>
            <button type="button" className={button} onClick={() => setAdding(false)}>
              {t('settings.usage.cancel')}
            </button>
          </div>
        </div>
      )}
      {view?.state === 'other' && (
        <p role="status" className="text-ink-2 text-[12px]">
          {t('settings.usage.exact.other')}
        </p>
      )}
      {view?.state === 'unreadable' && (
        <p role="status" className="text-ink-2 text-[12px]">
          {t('settings.usage.exact.unreadable', { path: view.settingsPath })}
        </p>
      )}
      {view?.state === 'unavailable' && (
        <p role="status" className="text-ink-2 text-[12px]">
          {t('settings.usage.exact.unavailable')}
        </p>
      )}
      {on && !link.stuck && (
        <p role="status" className="text-ink-2 text-[12px]">
          {leftover && view
            ? t('settings.usage.exact.leftover', { path: view.settingsPath })
            : t('settings.usage.exact.on')}
        </p>
      )}
      {link.stuck && view && (
        <p role="alert" className="text-[12px] text-red-600">
          {t('settings.usage.exact.stuck', { path: view.settingsPath })}
        </p>
      )}
      {link.failed && (
        <p role="alert" className="text-[12px] text-red-600">
          {t('settings.usage.failed')}
        </p>
      )}
    </div>
  );
}

/** Other log folders (D-122): another Claude config folder, such as an APX profile, read like `~/.claude`. */
/** The newest project folders seen in a source, so a profile can be told apart by what was worked on. */
function recentProjects(sessions: UsageSessionView[], label: string): string[] {
  const names = sessions
    .filter((s) => s.source === label && s.folder)
    .sort((a, b) => b.lastAt - a.lastAt)
    .map((s) => s.folder);
  return [...new Set(names)].slice(0, 3);
}

function SourcesBlock({
  sources,
  sessions,
  summary,
}: {
  sources: Sources;
  sessions: UsageSessionView[];
  summary: UsageSummary | null;
}) {
  const { t } = useTranslation();
  /** What Claude Code reported for a folder's own account: it tells two profiles apart. */
  const limitsText = (label: string): string | null => {
    const limits = summary?.sourceLimits.find((e) => e.source === label)?.limits;
    if (!limits) return null;
    const parts = [
      limits.fiveHour &&
        t('settings.usage.sources.limitFive', { percent: Math.round(limits.fiveHour.usedPercent) }),
      limits.sevenDay &&
        t('settings.usage.sources.limitSeven', {
          percent: Math.round(limits.sevenDay.usedPercent),
        }),
    ].filter(Boolean);
    return parts.length > 0
      ? t('settings.usage.sources.limits', { limits: parts.join(' · ') })
      : null;
  };
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-[13px] font-medium">{t('settings.usage.sources.title')}</h4>
      <p className="text-ink-2 text-[12px]">{t('settings.usage.sources.hint')}</p>
      {sources.list.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {sources.list.map((source, index) => (
            <li key={source.path} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <input
                  aria-label={t('settings.usage.sources.name', { path: source.path })}
                  defaultValue={source.label}
                  maxLength={24}
                  disabled={sources.busy}
                  onBlur={(event) => void sources.rename(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  className={`${field} w-32`}
                />
                <span
                  className="text-ink-2 min-w-0 flex-1 truncate text-[12px]"
                  style={{ direction: 'rtl', textAlign: 'left' }}
                  title={source.path}
                >
                  <bdi>{source.path}</bdi>
                </span>
                <button
                  type="button"
                  disabled={sources.busy}
                  onClick={() => void sources.remove(index)}
                  className={button}
                >
                  {t('settings.usage.sources.remove')}
                </button>
              </div>
              <p className="text-ink-2 text-[11px]">
                {[
                  (() => {
                    const projects = recentProjects(sessions, source.label);
                    return projects.length > 0
                      ? t('settings.usage.sources.recent', { projects: projects.join(', ') })
                      : t('settings.usage.sources.noRecent');
                  })(),
                  limitsText(source.label),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={sources.busy}
          onClick={() => void sources.add()}
          className={button}
        >
          {t('settings.usage.sources.add')}
        </button>
        <button
          type="button"
          disabled={sources.busy}
          onClick={() => void sources.addProfiles()}
          className={button}
        >
          {t('settings.usage.sources.addApx')}
        </button>
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.usage.sources.rereads')}</p>
      {sources.noneFound && (
        <p role="status" className="text-[12px]">
          {t('settings.usage.sources.noneFound')}
        </p>
      )}
      {sources.failed && (
        <p role="alert" className="text-[12px] text-red-600">
          {t('settings.usage.sources.failed')}
        </p>
      )}
    </div>
  );
}
