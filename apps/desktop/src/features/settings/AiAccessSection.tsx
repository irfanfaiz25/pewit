import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { Switch } from '@/components/ui/Switch';
import { AGENT_TOOLS, type Agent, type AgentTool, type Approval } from '@/lib/ipc/agents';
import { errorMessageKey } from '@/lib/ipc/data';
import type { Space } from '@/lib/ipc/generated/Space';
import { AccessPicker } from './AccessPicker';
import { ConnectPanel } from './ConnectPanel';
import { levelOf, missingAddTools, toolsOf, type AccessLevel } from './agentAccess';
import type { Agents } from './useAgents';

interface AiAccessSectionProps {
  agents: Agents;
}

const field =
  'bg-raised border-line text-ink h-8 w-full rounded-md border px-2 text-[13px] focus-visible:outline-2';
const primary =
  'bg-clay text-on-clay h-8 shrink-0 rounded-md px-3 text-[12px] font-semibold disabled:opacity-50';
const quiet =
  'text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50';

/** Space checkboxes: which Spaces an agent may see. */
function SpacePicker({
  spaces,
  chosen,
  onChange,
  legend,
}: {
  spaces: Space[];
  chosen: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  legend: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-ink-2 mb-1 text-[12px]">{legend}</legend>
      {spaces.map((space) => (
        <label key={space.id} className="flex items-center gap-2 text-[13px]">
          <Checkbox
            label={space.name}
            checked={chosen.has(space.id)}
            onChange={(on) => {
              const next = new Set(chosen);
              if (on) next.add(space.id);
              else next.delete(space.id);
              onChange(next);
            }}
          />
          <span aria-hidden="true">{space.name}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Todos of a list that are shown before "Show all". */
const TODOS_AT_FIRST = 8;

/**
 * A link an agent asked for (14E, D-097): what, how big and for how long, with Deny first and focused, so Enter or
 * Space says no. Nobody answering in two minutes is also no. A list shows its todos, since its name says nothing of them.
 */
function ApprovalCard({
  approval,
  busy,
  onApprove,
  onDeny,
  first,
}: {
  approval: Approval;
  busy: boolean;
  onApprove: () => void;
  onDeny: () => void;
  first: boolean;
}) {
  const { t, i18n } = useTranslation();
  const denyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (first) denyButton.current?.focus();
  }, [first]);
  const size = new Intl.NumberFormat(i18n.language, {
    style: 'unit',
    unit: 'kilobyte',
    maximumFractionDigits: 1,
  }).format(Math.max(0.1, approval.bytes / 1024));
  const until = new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(
    new Date(approval.expiresAt),
  );
  const list = approval.kind === 'todos';
  const question = t(list ? 'settings.ai.askListTitle' : 'settings.ai.askTitle', {
    name: approval.agentName,
    title: approval.title,
    count: approval.todos.length,
  });
  const [all, setAll] = useState(false);
  const todosRef = useRef<HTMLUListElement>(null);
  const shown = all ? approval.todos : approval.todos.slice(0, TODOS_AT_FIRST);
  return (
    <li
      aria-label={question}
      className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
    >
      <p className="text-[13px] font-semibold">{question}</p>
      <p className="text-ink-2 text-[12px]">
        {t(`settings.ai.askKind.${approval.kind}`)} · {size} ·{' '}
        {t('settings.ai.askDays', { count: approval.days })}
      </p>
      {list && (
        <>
          <ul
            ref={todosRef}
            tabIndex={-1}
            aria-label={t('settings.ai.askTodos')}
            className="list-disc pl-4 text-[12px] wrap-anywhere"
          >
            {shown.map((title, index) => (
              <li key={index}>{title}</li>
            ))}
          </ul>
          {shown.length < approval.todos.length && (
            <button
              type="button"
              className={`${quiet} self-start`}
              onClick={() => {
                // The button goes away, so the focus moves to what it opened.
                todosRef.current?.focus();
                setAll(true);
              }}
            >
              {t('settings.ai.askAll', { count: approval.todos.length })}
            </button>
          )}
          <p className="text-ink-2 text-[12px]">{t('settings.ai.askListHint')}</p>
        </>
      )}
      <p className="text-ink-2 text-[12px]">{t('settings.ai.askHint', { until })}</p>
      <div className="flex gap-2">
        <button
          ref={denyButton}
          type="button"
          disabled={busy}
          className="bg-raised border-line text-ink h-8 shrink-0 rounded-md border px-3 text-[12px] font-semibold"
          onClick={onDeny}
        >
          {t('settings.ai.deny')}
        </button>
        <button type="button" disabled={busy} className={quiet} onClick={onApprove}>
          {t('settings.ai.approve', { count: approval.days })}
        </button>
      </div>
    </li>
  );
}

/**
 * Settings → AI access (Phase 14B, D-094): one switch for the local MCP socket, the agents allowed to read Pewit
 * (each with its own token and Spaces), and what an agent then does with the data said plainly. A new token is shown
 * once, with a Copy button. Since 14D (D-096): what each agent may change, and the activity log with Undo.
 */
export function AiAccessSection({ agents }: AiAccessSectionProps) {
  const { t, i18n } = useTranslation();
  const nameId = useId();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ agent: Agent; chosen: ReadonlySet<string> } | null>(
    null,
  );
  const [level, setLevel] = useState<AccessLevel>('read');
  const [custom, setCustom] = useState<ReadonlySet<AgentTool>>(new Set());
  const [editingTools, setEditingTools] = useState<{
    agent: Agent;
    level: AccessLevel;
    custom: ReadonlySet<AgentTool>;
  } | null>(null);
  const [setupFor, setSetupFor] = useState<string | null>(null);
  const { enabled, spaces, busy, error, fresh } = agents;
  const nameField = useRef<HTMLInputElement>(null);
  // Opening the form puts the cursor in its first field.
  useEffect(() => {
    if (adding) nameField.current?.focus();
  }, [adding]);

  const spaceName = (id: string) => spaces.find((space) => space.id === id)?.name;
  const when = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(ms),
    );

  const submit = async () => {
    if (await agents.create(name, [...chosen], toolsOf(level, custom))) {
      setAdding(false);
      setName('');
      setChosen(new Set());
      setLevel('read');
      setCustom(new Set());
      setSetupFor(null);
    }
  };

  return (
    <section aria-labelledby="ai-title" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="ai-title" className="text-[14px] font-medium">
            {t('settings.ai.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.ai.hint')}</p>
        </div>
        <Switch
          label={t('settings.ai.switch')}
          checked={enabled === true}
          disabled={enabled === null || busy}
          onChange={(next) => void agents.setEnabled(next)}
        />
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.ai.privacy')}</p>

      {agents.news && agents.agents.some((agent) => !agent.revoked) && (
        <section
          aria-labelledby="ai-news"
          className="bg-card border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <h4 id="ai-news" className="text-[13px] font-semibold">
            {t('settings.ai.news.title')}
          </h4>
          <p className="text-ink-2 text-[12px]">{t('settings.ai.news.reads')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.ai.news.change')}</p>
          <button
            type="button"
            disabled={busy}
            className="bg-raised border-line text-ink h-8 self-start rounded-md border px-3 text-[12px]"
            onClick={() => void agents.dismissNews()}
          >
            {t('settings.ai.news.ok')}
          </button>
        </section>
      )}

      {agents.approvals.length > 0 && (
        <section aria-labelledby="ai-asks" className="flex flex-col gap-2">
          <h4 id="ai-asks" className="text-[13px] font-medium">
            {t('settings.ai.asks')}
          </h4>
          <ul aria-labelledby="ai-asks" className="flex flex-col gap-2">
            {agents.approvals.map((approval, index) => (
              <ApprovalCard
                key={approval.id}
                approval={approval}
                busy={busy}
                first={index === 0}
                onApprove={() => void agents.approve(approval)}
                onDeny={() => void agents.deny(approval)}
              />
            ))}
          </ul>
        </section>
      )}

      {enabled === false && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-warning text-[12px]">
            {t('settings.ai.connect.off')}
          </p>
          <button
            type="button"
            disabled={busy}
            className={quiet}
            onClick={() => void agents.setEnabled(true)}
          >
            {t('settings.ai.turnOn')}
          </button>
        </div>
      )}

      {fresh && (
        <ConnectPanel
          agent={agents.agents.find((a) => a.id === fresh.agent.id) ?? fresh.agent}
          helperPath={agents.helperPath}
          token={fresh.token}
          enabled={enabled === true}
          spaceNames={fresh.agent.spaceIds.map((id) => spaceName(id) ?? '').filter(Boolean)}
          copy={agents.copy}
          onDone={agents.dismissToken}
        />
      )}

      {agents.agents.length === 0 && !adding && (
        <p className="text-ink-2 text-[12px]">{t('settings.ai.empty')}</p>
      )}
      {agents.agents.length > 0 && (
        <ul aria-label={t('settings.ai.list')} className="flex flex-col gap-1.5">
          {agents.agents.map((agent) => (
            <li
              key={agent.id}
              className="bg-card border-line flex flex-col gap-2 rounded-lg border px-3 py-2"
            >
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{agent.name}</span>
                  <span className="text-ink-2 block text-[11px]">
                    {agent.revoked
                      ? t('settings.ai.revoked')
                      : agent.spaceIds
                          .map((id) => spaceName(id))
                          .filter(Boolean)
                          .join(', ') || t('settings.ai.noSpaces')}
                    {' · '}
                    {agent.lastUsedAt
                      ? t('settings.ai.lastUsed', { when: when(agent.lastUsedAt) })
                      : t('settings.ai.neverUsed')}
                  </span>
                  {!agent.revoked && missingAddTools(agent.tools).length > 0 && (
                    <span className="text-ink-2 block text-[11px]">
                      {t('settings.ai.cannotAdd', {
                        what: missingAddTools(agent.tools)
                          .map((tool) => t(`settings.ai.addKinds.${tool}`))
                          .join(', '),
                      })}{' '}
                      <button
                        type="button"
                        disabled={busy}
                        className="text-clay-text underline underline-offset-2"
                        aria-label={t('settings.ai.changeAccessLabel', { name: agent.name })}
                        onClick={() =>
                          setEditingTools({
                            agent,
                            level: levelOf(agent.tools),
                            custom: new Set(agent.tools),
                          })
                        }
                      >
                        {t('settings.ai.changeAccess')}
                      </button>
                    </span>
                  )}
                  {!agent.revoked && (
                    <span className="text-ink-2 block text-[11px]">
                      {agent.tools.length === 0
                        ? t('settings.ai.readOnly')
                        : t('settings.ai.canChange', {
                            tools: agent.tools
                              .map((tool) => t(`settings.ai.tools.${tool}`))
                              .join(', '),
                          })}
                    </span>
                  )}
                </span>
                {agent.revoked ? (
                  <button
                    type="button"
                    disabled={busy}
                    className={quiet}
                    aria-label={t('settings.ai.forgetLabel', { name: agent.name })}
                    onClick={() => void agents.forget(agent)}
                  >
                    {t('settings.ai.forget')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={quiet}
                      aria-expanded={setupFor === agent.id}
                      aria-label={t('settings.ai.showSetupLabel', { name: agent.name })}
                      onClick={() => setSetupFor(setupFor === agent.id ? null : agent.id)}
                    >
                      {t('settings.ai.showSetup')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={quiet}
                      aria-label={t('settings.ai.spacesLabel', { name: agent.name })}
                      onClick={() => setEditing({ agent, chosen: new Set(agent.spaceIds) })}
                    >
                      {t('settings.ai.spaces')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={quiet}
                      aria-label={t('settings.ai.changesLabel', { name: agent.name })}
                      onClick={() =>
                        setEditingTools({
                          agent,
                          level: levelOf(agent.tools),
                          custom: new Set(agent.tools),
                        })
                      }
                    >
                      {t('settings.ai.changes')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={`${quiet} text-warning`}
                      aria-label={t('settings.ai.revokeLabel', { name: agent.name })}
                      onClick={() => void agents.revoke(agent)}
                    >
                      {t('settings.ai.revoke')}
                    </button>
                  </>
                )}
              </div>
              {setupFor === agent.id && !agent.revoked && (
                <ConnectPanel
                  agent={agent}
                  helperPath={agents.helperPath}
                  enabled={enabled === true}
                  spaceNames={agent.spaceIds.map((id) => spaceName(id) ?? '').filter(Boolean)}
                  copy={agents.copy}
                  busy={busy}
                  onDone={() => setSetupFor(null)}
                  onNewToken={() => {
                    setSetupFor(null);
                    void agents.rotate(agent);
                  }}
                />
              )}
              {editing?.agent.id === agent.id && (
                <div className="flex flex-col gap-2">
                  <SpacePicker
                    spaces={spaces}
                    chosen={editing.chosen}
                    legend={t('settings.ai.spacesLegend')}
                    onChange={(next) => setEditing({ agent, chosen: next })}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={primary}
                      disabled={busy || editing.chosen.size === 0}
                      onClick={() =>
                        void agents
                          .setSpaces(agent, [...editing.chosen])
                          .then((ok) => ok && setEditing(null))
                      }
                    >
                      {t('settings.ai.save')}
                    </button>
                    <button type="button" className={quiet} onClick={() => setEditing(null)}>
                      {t('settings.ai.cancel')}
                    </button>
                  </div>
                </div>
              )}
              {editingTools?.agent.id === agent.id && (
                <div className="flex flex-col gap-2">
                  <AccessPicker
                    level={editingTools.level}
                    custom={editingTools.custom}
                    onChange={(nextLevel, nextCustom) =>
                      setEditingTools({ agent, level: nextLevel, custom: nextCustom })
                    }
                  />
                  <p className="text-ink-2 text-[12px]">{t('settings.ai.appliesNext')}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={primary}
                      disabled={busy}
                      onClick={() =>
                        void agents
                          .setTools(
                            agent,
                            AGENT_TOOLS.filter((tool) =>
                              toolsOf(editingTools.level, editingTools.custom).includes(tool),
                            ),
                          )
                          .then((ok) => ok && setEditingTools(null))
                      }
                    >
                      {t('settings.ai.save')}
                    </button>
                    <button type="button" className={quiet} onClick={() => setEditingTools(null)}>
                      {t('settings.ai.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <form
          className="border-line flex flex-col gap-3 rounded-lg border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-ink-2 text-[12px]">
              {t('settings.ai.name')}
            </label>
            <input
              id={nameId}
              value={name}
              ref={nameField}
              maxLength={60}
              placeholder={t('settings.ai.namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
              className={field}
            />
          </div>
          <SpacePicker
            spaces={spaces}
            chosen={chosen}
            legend={t('settings.ai.spacesLegend')}
            onChange={setChosen}
          />
          <AccessPicker
            level={level}
            custom={custom}
            onChange={(nextLevel, nextCustom) => {
              setLevel(nextLevel);
              setCustom(nextCustom);
            }}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className={primary}
              disabled={busy || enabled !== true || name.trim() === '' || chosen.size === 0}
            >
              {t('settings.ai.create')}
            </button>
            <button type="button" className={quiet} onClick={() => setAdding(false)}>
              {t('settings.ai.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button
            type="button"
            className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
            onClick={() => setAdding(true)}
          >
            {t('settings.ai.add')}
          </button>
        </div>
      )}

      <section aria-labelledby="ai-activity" className="flex flex-col gap-2">
        <h4 id="ai-activity" className="text-[13px] font-medium">
          {t('settings.ai.activity')}
        </h4>
        {agents.activity.length === 0 ? (
          <p className="text-ink-2 text-[12px]">{t('settings.ai.activityEmpty')}</p>
        ) : (
          <ul aria-labelledby="ai-activity" className="flex flex-col gap-1">
            {agents.activity.map((entry) => {
              const action = t(`settings.ai.actions.${entry.tool}`);
              return (
                <li
                  key={entry.id}
                  className="border-line flex items-center gap-3 border-b py-1.5 last:border-b-0"
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[13px] ${entry.undoneAt ? 'text-ink-2 line-through' : ''}`}
                    >
                      {t('settings.ai.did', { name: entry.agentName, action })}: {entry.summary}
                    </span>
                    <span className="text-ink-2 block text-[11px]">{when(entry.createdAt)}</span>
                  </span>
                  {entry.undoneAt ? (
                    <span className="text-ink-2 shrink-0 text-[12px]">
                      {t('settings.ai.undone')}
                    </span>
                  ) : entry.sent ? (
                    <span className="text-ink-2 shrink-0 text-[12px]">{t('settings.ai.sent')}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      className={quiet}
                      aria-label={t('settings.ai.undoLabel', {
                        name: entry.agentName,
                        action,
                        summary: entry.summary,
                      })}
                      onClick={() => void agents.undo(entry)}
                    >
                      {t('settings.ai.undo')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 text-[12px]">
        {error ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') }) : ''}
      </p>
    </section>
  );
}
