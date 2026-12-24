import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lapwing } from '@/features/mascot/Lapwing';
import { ProgressBar } from './ProgressBar';
import { isInstalling, percentOf } from './progress';
import { ReleaseNotes } from './ReleaseNotes';
import type { Updater } from './useUpdater';

interface UpdateCardProps {
  updater: Updater;
  /** Back to Home. */
  onClose: () => void;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** The lapwing is on (Settings): it comes to say the update is done. */
  bird?: boolean;
  still?: boolean;
}

const quiet =
  'h-7 shrink-0 cursor-default rounded-full bg-white/10 px-3 text-[12px] font-medium text-white/85 hover:bg-white/15';
const loud =
  'bg-clay hover:bg-clay-hover text-on-clay h-7 shrink-0 cursor-default rounded-full px-3 text-[12px] font-semibold';
const faint =
  'h-7 shrink-0 cursor-default rounded-full px-1 text-[12px] text-white/60 hover:text-white/85';

/**
 * The update in the open notch (D-141), in place of Home: what is new with Install, Later and
 * Skip; how far the download is; and once after the restart, that it is done.
 */
export function UpdateCard({
  updater,
  onClose,
  focusable,
  bird = false,
  still = false,
}: UpdateCardProps) {
  const { t } = useTranslation();
  const [showChanges, setShowChanges] = useState(false);
  const { state } = updater;
  if (!state) return null;
  const tab = focusable ? 0 : -1;
  const { phase, available, whatsNew } = state;

  if (whatsNew) {
    return (
      <section aria-label={t('update.done.title', { version: whatsNew.version })}>
        <div className="flex flex-col items-center gap-2 py-2 text-center text-white">
          {bird && (
            <span aria-hidden="true">
              <Lapwing
                mood="done"
                moment={still ? null : 'hop'}
                loop={null}
                sweat={false}
                still={still}
                size={36}
              />
            </span>
          )}
          <h2 className="font-serif text-[20px] italic">
            {t('update.done.title', { version: whatsNew.version })}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              tabIndex={tab}
              aria-expanded={showChanges}
              className={quiet}
              onClick={() => setShowChanges((shown) => !shown)}
            >
              {t('update.changes')}
            </button>
            <button
              type="button"
              tabIndex={tab}
              className={loud}
              onClick={() => {
                updater.seen();
                onClose();
              }}
            >
              {t('update.done.ok')}
            </button>
          </div>
        </div>
        {showChanges && (
          <div className="home-scroll mt-2 max-h-52 overflow-y-auto">
            <ReleaseNotes notes={whatsNew.notes} tone="dark" />
          </div>
        )}
      </section>
    );
  }

  if (isInstalling(phase)) {
    return (
      <section className="flex flex-col gap-3 py-1 text-white">
        <h2 className="font-serif text-[20px] italic">
          {t(phase.kind === 'installing' ? 'update.installing' : 'update.downloading')}
        </h2>
        <ProgressBar percent={percentOf(phase)} />
        <p className="text-[12px] text-white/60">{t('update.verified')}</p>
        <button type="button" tabIndex={tab} className={`${quiet} w-fit`} onClick={onClose}>
          {t('update.hide')}
        </button>
      </section>
    );
  }

  if (!available) return null;

  return (
    <section
      className="flex min-h-0 flex-col gap-3 text-white"
      aria-label={t('update.title', { version: available.version })}
    >
      <div>
        <h2 className="font-serif text-[20px] italic">
          {t('update.title', { version: available.version })}
        </h2>
        <p className="font-mono text-[11px] text-white/55">
          {state.currentVersion} → {available.version}
        </p>
      </div>
      {phase.kind === 'failed' && (
        <p role="alert" className="text-warning text-[12px]">
          {t(`settings.updates.errors.${phase.error}`)}
        </p>
      )}
      {/* Only the list scrolls, so the buttons stay in view. */}
      <div className="home-scroll max-h-52 min-h-0 overflow-y-auto">
        <ReleaseNotes notes={available.notes} tone="dark" />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!state.skipped && (
          <button
            type="button"
            tabIndex={tab}
            className={faint}
            onClick={() => {
              updater.skip(available.version);
              onClose();
            }}
          >
            {t('update.skip')}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" tabIndex={tab} className={quiet} onClick={onClose}>
          {t('update.later')}
        </button>
        <button type="button" tabIndex={tab} className={loud} onClick={updater.install}>
          {t(phase.kind === 'failed' ? 'update.retry' : 'update.install')}
        </button>
      </div>
    </section>
  );
}
