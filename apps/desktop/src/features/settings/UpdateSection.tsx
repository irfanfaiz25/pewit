import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { useUpdater } from '@/features/update/useUpdater';
import {
  updaterErrorCode,
  type UpdateChannel,
  type UpdaterApi,
  type UpdaterErrorCode,
} from '@/lib/ipc/updater';
import { UpdateStatusCard, type Checked } from './UpdateStatusCard';

const CHANNELS: readonly UpdateChannel[] = ['stable', 'beta'];

/**
 * Updates (D-061, D-141): "Check for updates" is one request the user starts. The daily check is a
 * switch that starts off. Nothing is installed without the "Install and restart" click, and the
 * download is checked against Pewit's own key before it is used.
 */
export function UpdateSection({ api }: { api: UpdaterApi }) {
  const { t } = useTranslation();
  const updater = useUpdater(api);
  const { state, reload } = updater;
  const [checked, setChecked] = useState<Checked>('no');
  const [failure, setFailure] = useState<UpdaterErrorCode | null>(null);
  const [saveFailure, setSaveFailure] = useState<UpdaterErrorCode | null>(null);

  const change = useCallback(
    async (patch: { auto?: boolean; channel?: UpdateChannel }) => {
      setSaveFailure(null);
      try {
        await api.set(patch);
        // Another channel is another feed: what a check said no longer holds.
        if (patch.channel) {
          setChecked('no');
          setFailure(null);
        }
        await reload();
      } catch (caught) {
        setSaveFailure(updaterErrorCode(caught));
      }
    },
    [api, reload],
  );

  const check = async () => {
    setFailure(null);
    setChecked('checking');
    try {
      const result = await api.check();
      setChecked(result.kind === 'up_to_date' ? 'up_to_date' : 'no');
      await reload();
    } catch (caught) {
      setChecked('no');
      setFailure(updaterErrorCode(caught));
    }
  };

  if (!state) return null;
  const configured = state.configured;

  return (
    <section aria-label={t('settings.updates.label')} className="flex flex-col gap-3">
      <UpdateStatusCard
        updater={updater}
        state={state}
        checked={checked}
        failure={failure}
        onCheck={() => void check()}
      />

      <div className="bg-card border-line divide-line divide-y rounded-xl border">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-[14px] font-medium">{t('settings.updates.auto.label')}</p>
            <p className="text-ink-2 text-[12px]">{t('settings.updates.auto.hint')}</p>
          </div>
          <Switch
            label={t('settings.updates.auto.label')}
            checked={state.auto}
            disabled={!configured}
            onChange={(auto) => void change({ auto })}
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-[14px] font-medium">{t('settings.updates.channel.label')}</p>
          <SegmentedControl
            label={t('settings.updates.channel.label')}
            options={CHANNELS}
            value={state.channel}
            onChange={(channel) => void change({ channel })}
            renderOption={(option) => t(`settings.updates.channel.${option}`)}
          />
        </div>
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.updates.hint')}</p>
      {saveFailure && (
        <p role="alert" className="text-warning text-[12px]">
          {t(`settings.updates.errors.${saveFailure}`)}
        </p>
      )}
    </section>
  );
}
