import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { PillButton } from '@/components/ui/PillButton';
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
    <div className="bg-card mb-3 flex h-11 shrink-0 items-center gap-2.5 rounded-xl px-3.5 text-[13px]">
      <Icon name="download" className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span role="status" className="min-w-0 flex-1 truncate font-medium">
        {busy
          ? `${t('update.downloading')}${percent === null ? '' : ` ${percent}%`}`
          : state.phase.kind === 'failed'
            ? t('update.failed')
            : t('update.ready', { version })}
      </span>
      <PillButton size="sm" tabIndex={tab} onClick={onOpen}>
        {t('update.changes')}
      </PillButton>
      {!busy && state.phase.kind !== 'failed' && (
        <PillButton
          size="sm"
          tone="ember"
          tabIndex={tab}
          onClick={() => {
            onOpen();
            updater.install();
          }}
        >
          {t('update.installShort')}
        </PillButton>
      )}
    </div>
  );
}
