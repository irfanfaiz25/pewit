import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { isInstalling, percentOf } from './progress';
import type { Updater } from './useUpdater';

interface UpdateBannerProps {
  updater: Updater;
  onOpen: () => void;
  focusable: boolean;
}

/** One line on Home while a newer version waits (D-141), until it is installed or skipped. */
export function UpdateBanner({ updater, onOpen, focusable }: UpdateBannerProps) {
  const { t } = useTranslation();
  const { state } = updater;
  if (!state?.available || state.skipped) return null;
  const tab = focusable ? 0 : -1;
  const busy = isInstalling(state.phase);
  const percent = percentOf(state.phase);
  const version = state.available.version;

  return (
    <div className="update-banner flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-[12px]">
      <Icon name="download" className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span role="status" className="min-w-0 flex-1 truncate font-semibold text-white/95">
        {busy
          ? `${t('update.downloading')}${percent === null ? '' : ` ${percent}%`}`
          : state.phase.kind === 'failed'
            ? t('update.failed')
            : t('update.ready', { version })}
      </span>
      <button
        type="button"
        tabIndex={tab}
        onClick={onOpen}
        className="h-6 shrink-0 cursor-default rounded-full bg-white/10 px-2.5 text-[11px] font-medium text-white/85 hover:bg-white/15"
      >
        {t('update.changes')}
      </button>
      {!busy && state.phase.kind !== 'failed' && (
        <button
          type="button"
          tabIndex={tab}
          onClick={() => {
            onOpen();
            updater.install();
          }}
          className="bg-clay hover:bg-clay-hover text-on-clay h-6 shrink-0 cursor-default rounded-full px-2.5 text-[11px] font-semibold"
        >
          {t('update.installShort')}
        </button>
      )}
    </div>
  );
}
