import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { ProgressBar } from '@/features/update/ProgressBar';
import { isInstalling, percentOf } from '@/features/update/progress';
import { ReleaseNotes } from '@/features/update/ReleaseNotes';
import type { Updater } from '@/features/update/useUpdater';
import type { UpdaterErrorCode, UpdaterState } from '@/lib/ipc/updater';

/** What the last "Check for updates" of this visit is doing or said. */
export type Checked = 'no' | 'checking' | 'up_to_date';

interface UpdateStatusCardProps {
  updater: Updater;
  state: UpdaterState;
  checked: Checked;
  /** Why the last check did not work. */
  failure: UpdaterErrorCode | null;
  onCheck: () => void;
}

const button = 'h-8 shrink-0 rounded-md px-3 text-[12px] disabled:opacity-50';
const plain = `${button} bg-raised border-line text-ink border`;
const primary = `${button} bg-clay text-on-clay font-semibold`;

interface HeadProps {
  icon: IconName;
  tone: 'success' | 'info' | 'warning';
  title: string;
  /** Read out when it changes. */
  children?: ReactNode;
  action?: ReactNode;
}

function Head({ icon, tone, title, children, action }: HeadProps) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="update-orb" data-tone={tone}>
        <Icon name={icon} className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-serif text-[18px] leading-tight font-semibold">{title}</h3>
        {children}
      </div>
      {action}
    </div>
  );
}

/**
 * Where Pewit stands on updates, in one card (D-141): installing, failed, a newer version with what
 * is new, just updated, or the running version with "Check for updates". It says "up to date" only
 * when a check of this visit said so.
 */
export function UpdateStatusCard({
  updater,
  state,
  checked,
  failure,
  onCheck,
}: UpdateStatusCardProps) {
  const { t, i18n } = useTranslation();
  const [showChanges, setShowChanges] = useState(false);
  const { phase, available, whatsNew, currentVersion, configured } = state;

  const checkButton = (
    <button
      type="button"
      className={plain}
      disabled={!configured || checked === 'checking'}
      onClick={onCheck}
    >
      {t(checked === 'checking' ? 'settings.updates.checking' : 'settings.updates.check')}
    </button>
  );
  const card = 'bg-card border-line flex flex-col gap-3 rounded-xl border p-4';

  if (isInstalling(phase)) {
    return (
      <div className={card}>
        <Head
          icon="download"
          tone="info"
          title={t(phase.kind === 'installing' ? 'update.installing' : 'update.downloading')}
        >
          <p className="text-ink-2 text-[12px]">{t('settings.updates.verified')}</p>
        </Head>
        <ProgressBar percent={percentOf(phase)} />
      </div>
    );
  }

  if (phase.kind === 'failed') {
    return (
      <div className={card}>
        <Head
          icon="blocked"
          tone="warning"
          title={t('update.failed')}
          action={
            <button type="button" className={primary} onClick={updater.install}>
              {t('update.retry')}
            </button>
          }
        >
          <p role="alert" className="text-ink-2 text-[12px]">
            {t(`settings.updates.errors.${phase.error}`)}
          </p>
        </Head>
      </div>
    );
  }

  const problem = failure && (
    <p role="alert" className="text-warning text-[12px]">
      {t(`settings.updates.errors.${failure}`)}
    </p>
  );

  if (available) {
    return (
      <div className={card}>
        <Head
          icon="download"
          tone="info"
          title={t('update.title', { version: available.version })}
          action={checkButton}
        >
          <p className="text-ink-2 font-mono text-[11px]">
            {currentVersion} → {available.version}
          </p>
        </Head>
        {problem}
        <div className="max-h-64 overflow-auto">
          <ReleaseNotes notes={available.notes} tone="page" />
        </div>
        <div className="flex items-center justify-between gap-3">
          {state.skipped ? (
            <p className="text-ink-2 text-[12px]">{t('settings.updates.skipped')}</p>
          ) : (
            <button
              type="button"
              className="text-ink-2 hover:text-ink h-8 text-[12px]"
              onClick={() => updater.skip(available.version)}
            >
              {t('update.skip')}
            </button>
          )}
          <button type="button" className={primary} onClick={updater.install}>
            {t('update.install')}
          </button>
        </div>
      </div>
    );
  }

  if (whatsNew) {
    return (
      <div className={card}>
        <Head
          icon="check"
          tone="success"
          title={t('update.done.title', { version: whatsNew.version })}
          action={
            <button
              type="button"
              className={plain}
              aria-expanded={showChanges}
              onClick={() => setShowChanges((shown) => !shown)}
            >
              {t('update.changes')}
            </button>
          }
        >
          <p className="text-ink-2 text-[12px]">{t('settings.updates.installedHere')}</p>
        </Head>
        {showChanges && (
          <div className="max-h-64 overflow-auto">
            <ReleaseNotes notes={whatsNew.notes} tone="page" />
          </div>
        )}
      </div>
    );
  }

  const checkedAt = state.lastCheckedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(state.lastCheckedAt),
      )
    : null;
  return (
    <div className={card}>
      <Head
        icon="check"
        tone={configured ? 'success' : 'warning'}
        title={
          checked === 'up_to_date'
            ? t('settings.updates.upToDate')
            : t('settings.updates.running', { version: currentVersion })
        }
        action={checkButton}
      >
        <p role="status" className="text-ink-2 text-[12px]">
          {!configured
            ? t('settings.updates.notConfigured')
            : checked === 'up_to_date'
              ? currentVersion
              : checkedAt
                ? t('settings.updates.lastChecked', { when: checkedAt })
                : t('settings.updates.neverChecked')}
        </p>
      </Head>
      {problem}
    </div>
  );
}
