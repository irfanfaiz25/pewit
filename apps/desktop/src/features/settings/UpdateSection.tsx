import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import {
  updaterErrorCode,
  type UpdateChannel,
  type UpdaterApi,
  type UpdaterErrorCode,
} from '@/lib/ipc/updater';
import { ProgressBar } from '@/features/update/ProgressBar';
import { isInstalling, percentOf } from '@/features/update/progress';
import { ReleaseNotes } from '@/features/update/ReleaseNotes';
import { useUpdater } from '@/features/update/useUpdater';

const CHANNELS: readonly UpdateChannel[] = ['stable', 'beta'];

/**
 * Updates (D-061, D-141): "Check for updates" is one request the user starts. The daily check is a
 * switch that starts off. Nothing is installed without the "Install and restart" click, and the
 * download is checked against Pewit's own key before it is used.
 */
export function UpdateSection({ api }: { api: UpdaterApi }) {
  const { t, i18n } = useTranslation();
  const updater = useUpdater(api);
  const { state, reload } = updater;
  const [asked, setAsked] = useState<'no' | 'checking' | 'up_to_date'>('no');
  const [failure, setFailure] = useState<UpdaterErrorCode | null>(null);
  const install = state?.phase ?? { kind: 'idle' as const };
  const error = install.kind === 'failed' ? install.error : failure;
  const installing = isInstalling(install);

  const change = useCallback(
    async (patch: { auto?: boolean; channel?: UpdateChannel }) => {
      setFailure(null);
      try {
        await api.set(patch);
        if (patch.channel) setAsked('no');
        await reload();
      } catch (caught) {
        setFailure(updaterErrorCode(caught));
      }
    },
    [api, reload],
  );

  const check = async () => {
    setFailure(null);
    setAsked('checking');
    try {
      const result = await api.check();
      setAsked(result.kind === 'up_to_date' ? 'up_to_date' : 'no');
      await reload();
    } catch (caught) {
      setAsked('no');
      setFailure(updaterErrorCode(caught));
    }
  };

  const busy = asked === 'checking' || installing;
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
          {asked === 'checking' ? t('settings.updates.checking') : t('settings.updates.check')}
        </button>
        <p role="status" className="text-ink-2 text-[12px]">
          {asked === 'up_to_date' && t('settings.updates.upToDate')}
          {asked === 'no' && checkedAt && t('settings.updates.lastChecked', { when: checkedAt })}
        </p>
      </div>

      {state?.available && (
        <div className="bg-sunken border-line flex flex-col gap-2 rounded-md border p-3">
          <p className="text-[13px] font-medium">
            {t('settings.updates.available', { version: state.available.version })}
          </p>
          <div className="max-h-56 overflow-auto">
            <ReleaseNotes notes={state.available.notes} tone="page" />
          </div>
          {installing && <ProgressBar percent={percentOf(install)} />}
          <button
            type="button"
            disabled={installing}
            onClick={updater.install}
            className="bg-clay text-on-clay h-8 w-fit rounded-md px-3 text-[12px] font-semibold disabled:opacity-50"
          >
            {installing ? t('settings.updates.installing') : t('settings.updates.install')}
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
