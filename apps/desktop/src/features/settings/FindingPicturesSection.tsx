import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatSize } from '@/lib/formatSize';
import type { SettingsApi } from '@/lib/ipc/settings';

/** How much room the pictures of the findings take, and when they go (D-156). */
export function FindingPicturesSection({ api }: { api: Pick<SettingsApi, 'findingsBytes'> }) {
  const { t } = useTranslation();
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    api.findingsBytes().then(
      (size) => !gone && setBytes(size),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [api]);
  return (
    <section
      aria-labelledby="finding-pictures-title"
      className="flex items-start justify-between gap-3 pb-6"
    >
      <div>
        <h3 id="finding-pictures-title" className="text-[14px] font-medium">
          {t('settings.findingPictures.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">{t('settings.findingPictures.hint')}</p>
      </div>
      {bytes !== null && (
        <p className="text-ink-2 shrink-0 text-[12px] tabular-nums">
          {bytes === 0
            ? t('settings.findingPictures.none')
            : t('settings.findingPictures.size', { size: formatSize(bytes) })}
        </p>
      )}
    </section>
  );
}
