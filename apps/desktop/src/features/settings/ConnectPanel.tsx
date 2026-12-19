import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { Agent } from '@/lib/ipc/agents';
import { missingAddTools } from './agentAccess';
import {
  CONNECT_CLIENTS,
  TOKEN_PLACEHOLDER,
  clientSetup,
  type ConnectClient,
} from './connectClients';

/** How long a new agent may stay quiet before the screen lists the usual reasons. */
export const SLOW_AFTER_MS = 60_000;

const field =
  'bg-raised border-line text-ink h-8 w-full rounded-md border px-2 text-[13px] focus-visible:outline-2';
const primary =
  'bg-clay text-on-clay h-8 shrink-0 rounded-md px-3 text-[12px] font-semibold disabled:opacity-50';
const quiet =
  'text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50';

interface ConnectPanelProps {
  /** The agent as the list has it now (so `lastUsedAt` is current). */
  agent: Agent;
  helperPath: string;
  /** The token while it is still known (just made); absent when setup is shown again. */
  token?: string;
  /** Whether Allow AI agents is on: the usual first reason an agent cannot connect. */
  enabled: boolean;
  spaceNames: string[];
  copy: (text: string) => Promise<boolean>;
  onDone: () => void;
  /** Shown again, without the token: offers a new one. */
  onNewToken?: () => void;
  busy?: boolean;
}

/**
 * What to do with a new agent (D-101): the token once, the setup for each kind of agent with a Copy button, what
 * the agent may do, and a live "waiting for the first call" that turns into "Connected". Also shows the setup again
 * later, with a placeholder where the token was, since only a fingerprint of it is kept (D-094).
 */
export function ConnectPanel({
  agent,
  helperPath,
  token,
  enabled,
  spaceNames,
  copy,
  onDone,
  onNewToken,
  busy = false,
}: ConnectPanelProps) {
  const { t } = useTranslation();
  const [client, setClient] = useState<ConnectClient>('json');
  const [copied, setCopied] = useState<'token' | 'setup' | 'failed' | null>(null);
  const [slow, setSlow] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const connected = agent.lastUsedAt !== null;
  const shown = token ?? TOKEN_PLACEHOLDER;
  const setup = clientSetup(client, helperPath, shown);

  // A new agent that stays quiet for a minute gets the usual reasons.
  useEffect(() => {
    if (connected || !token) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connected, token]);

  const missing = missingAddTools(agent.tools);
  const can =
    agent.tools.length === 0
      ? t('settings.ai.connect.canRead', { spaces: spaceNames.join(', ') })
      : t('settings.ai.connect.canAlso', {
          spaces: spaceNames.join(', '),
          tools: agent.tools.map((tool) => t(`settings.ai.tools.${tool}`)).join(', '),
        });

  const copyText = async (text: string, what: 'token' | 'setup') =>
    setCopied((await copy(text)) ? what : 'failed');

  return (
    <div
      role="region"
      aria-label={t(token ? 'settings.ai.tokenTitle' : 'settings.ai.setupTitle', {
        name: agent.name,
      })}
      className="bg-clay-soft border-line flex flex-col gap-3 rounded-lg border p-3"
    >
      <p className="text-[13px] font-semibold">
        {t(token ? 'settings.ai.tokenTitle' : 'settings.ai.setupTitle', { name: agent.name })}
      </p>

      {!enabled && (
        <p role="alert" className="text-warning text-[12px]">
          {t('settings.ai.connect.off')}
        </p>
      )}

      {token ? (
        <>
          <p className="text-ink-2 text-[12px]">{t('settings.ai.tokenOnce')}</p>
          <div className="flex gap-2">
            <input
              readOnly
              aria-label={t('settings.ai.token')}
              value={token}
              onFocus={(event) => event.currentTarget.select()}
              className={`${field} font-mono text-[11px]`}
            />
            <button type="button" className={primary} onClick={() => void copyText(token, 'token')}>
              {t('settings.ai.copy')}
            </button>
          </div>
        </>
      ) : (
        <p className="text-ink-2 text-[12px]">{t('settings.ai.connect.noToken')}</p>
      )}

      <p className="text-ink-2 text-[12px]">{t('settings.ai.connect.pick')}</p>
      <SegmentedControl
        fill
        label={t('settings.ai.connect.client')}
        options={CONNECT_CLIENTS}
        value={client}
        onChange={(next) => {
          setClient(next);
          setCopied(null);
        }}
        renderOption={(option) => t(`settings.ai.connect.clients.${option}`)}
      />
      <p className="text-ink-2 text-[12px]">{t(`settings.ai.connect.where.${client}`)}</p>
      <pre
        aria-label={t('settings.ai.config')}
        className="bg-raised border-line overflow-x-auto rounded-md border p-2 font-mono text-[11px] whitespace-pre-wrap"
      >
        {setup}
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="bg-raised border-line text-ink h-8 shrink-0 rounded-md border px-3 text-[12px]"
          onClick={() => void copyText(setup, 'setup')}
        >
          {t('settings.ai.connect.copySetup')}
        </button>
        <button type="button" className={quiet} onClick={onDone}>
          {t('settings.ai.done')}
        </button>
        <span role="status" className="text-ink-2 text-[12px]">
          {copied === 'token'
            ? t('settings.ai.copied')
            : copied === 'setup'
              ? t('settings.ai.connect.copiedSetup')
              : copied === 'failed'
                ? t('settings.ai.copyFailed')
                : ''}
        </span>
      </div>

      <p className="text-ink-2 text-[12px]">{can}</p>
      {missing.length > 0 && (
        <p className="text-ink-2 text-[12px]">{t('settings.ai.connect.changeLater')}</p>
      )}

      <p
        role="status"
        className={`text-[12px] font-medium ${connected ? 'text-success' : 'text-ink-2'}`}
      >
        {connected ? t('settings.ai.connect.connected') : t('settings.ai.connect.waiting')}
      </p>
      {slow && !connected && (
        <ul className="text-ink-2 list-disc pl-4 text-[12px]">
          <li>{t('settings.ai.connect.slow.switch')}</li>
          <li>{t('settings.ai.connect.slow.restart')}</li>
          <li>{t('settings.ai.connect.slow.path')}</li>
          <li>{t('settings.ai.connect.slow.ask')}</li>
        </ul>
      )}

      {!token && onNewToken && (
        <div className="flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <span className="text-ink-2 text-[12px]">{t('settings.ai.connect.newTokenAsk')}</span>
              <button
                type="button"
                disabled={busy}
                className={primary}
                onClick={() => {
                  setConfirming(false);
                  onNewToken();
                }}
              >
                {t('settings.ai.connect.newTokenYes')}
              </button>
              <button type="button" className={quiet} onClick={() => setConfirming(false)}>
                {t('settings.ai.cancel')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              className={quiet}
              onClick={() => setConfirming(true)}
            >
              {t('settings.ai.connect.newToken')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
