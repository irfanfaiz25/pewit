import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import {
  updaterErrorCode,
  type UpdateChannel,
  type UpdaterApi,
  type UpdaterErrorCode,
  type UpdaterState,
} from '@/lib/ipc/updater';

type Phase =
  | { name: 'idle' }
  | { name: 'checking' }
  | { name: 'up_to_date' }
  | { name: 'available'; version: string; notes: string | null }
  | { name: 'installing' };

const CHANNELS: readonly UpdateChannel[] = ['stable', 'beta'];

/**
 * Updates (D-061): "Check for updates" is one request the user starts. The daily check is a
 * switch that starts off. Nothing is installed without the "Install and restart" click, and the
 * download is checked against Pewit's own key before it is used.
 */
export function UpdateSection({ api }: { api: UpdaterApi }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<UpdaterState | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [error, setError] = useState<UpdaterErrorCode | null>(null);

  useEffect(() => {
    let active = true;
    api
      .state()
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => {
        if (active) setError('failed');
      });
    return () => {
      active = false;
    };
  }, [api]);

  const change = useCallback(
    async (patch: { auto?: boolean; channel?: UpdateChannel }) => {
      setError(null);
      try {
        setState(await api.set(patch));
        // Another channel is another feed; what was found on the old one no longer applies.
        if (patch.channel) setPhase({ name: 'idle' });
      } catch (caught) {
        setError(updaterErrorCode(caught));
      }
    },
    [api],
  );

  const check = async () => {
    setError(null);
    setPhase({ name: 'checking' });
    try {
      const result = await api.check();
      setPhase(
        result.kind === 'available'
          ? { name: 'available', version: result.version, notes: result.notes }
          : { name: 'up_to_date' },
      );
      setState(await api.state());
    } catch (caught) {
      setPhase({ name: 'idle' });
      setError(updaterErrorCode(caught));
    }
  };

  const install = async () => {
    setError(null);
    setPhase({ name: 'installing' });
    try {
      await api.install();
      await api.restart();
    } catch (caught) {
      setPhase({ name: 'idle' });
      setError(updaterErrorCode(caught));
    }
  };

  const busy = phase.name === 'checking' || phase.name === 'installing';
  const configured = state?.configured ?? false;
  const checkedAt = state?.lastCheckedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(state.lastCheckedAt),
      )
    : null;

  return (
    <section aria-labelledby="updates-title" className="flex flex-col gap-3">
      <div>
        <h3 id="updates-title" className="text-[14px] font-medium">
          {t('settings.updates.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">
          {state && !configured ? t('settings.updates.notConfigured') : t('settings.updates.hint')}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!configured || busy}
          onClick={() => void check()}
          className="bg-raised border-line text-ink h-8 shrink-0 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {phase.name === 'checking' ? t('settings.updates.checking') : t('settings.updates.check')}
        </button>
        <p role="status" className="text-ink-2 text-[12px]">
          {phase.name === 'up_to_date' && t('settings.updates.upToDate')}
          {phase.name === 'idle' &&
            checkedAt &&
            t('settings.updates.lastChecked', { when: checkedAt })}
        </p>
      </div>

      {(phase.name === 'available' || phase.name === 'installing') && (
        <div className="bg-sunken border-line flex flex-col gap-2 rounded-md border p-3">
          <p className="text-[13px] font-medium">
            {t('settings.updates.available', {
              version: phase.name === 'available' ? phase.version : '',
            })}
          </p>
          {phase.name === 'available' && phase.notes && (
            <pre className="text-ink-2 max-h-40 overflow-auto font-sans text-[12px] break-words whitespace-pre-wrap select-text">
              {phase.notes}
            </pre>
          )}
          <button
            type="button"
            disabled={phase.name === 'installing'}
            onClick={() => void install()}
            className="bg-clay text-on-clay h-8 w-fit rounded-md px-3 text-[12px] font-semibold disabled:opacity-50"
          >
            {phase.name === 'installing'
              ? t('settings.updates.installing')
              : t('settings.updates.install')}
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-medium">{t('settings.updates.auto.label')}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.updates.auto.hint')}</p>
        </div>
        <Switch
          label={t('settings.updates.auto.label')}
          checked={state?.auto ?? false}
          disabled={!state || !configured}
          onChange={(auto) => void change({ auto })}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] font-medium">{t('settings.updates.channel.label')}</p>
        <SegmentedControl
          label={t('settings.updates.channel.label')}
          options={CHANNELS}
          value={state?.channel ?? 'stable'}
          onChange={(channel) => void change({ channel })}
          renderOption={(option) => t(`settings.updates.channel.${option}`)}
        />
      </div>

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.updates.errors.${error}`) : ''}
      </p>
    </section>
  );
}
