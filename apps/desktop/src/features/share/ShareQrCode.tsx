import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Share, ShareQr } from '@/lib/ipc/share';
import type { SharesControl } from './useShares';

/** Blank modules around the code, as the QR standard asks, so a phone can find its edges. */
const QUIET = 4;

/**
 * The QR code of a link, to open it on a phone. Always dark on light, in both themes (scanners need that). It
 * holds the key like the link does, so it is drawn only while shown and never kept.
 */
export function ShareQrCode({ share, shares }: { share: Share; shares: SharesControl }) {
  const { t } = useTranslation();
  const [qr, setQr] = useState<ShareQr | null>(null);
  const [failed, setFailed] = useState(false);
  const { qr: load } = shares;

  useEffect(() => {
    let live = true;
    void load(share).then((result) => {
      if (!live) return;
      setQr(result);
      setFailed(result === null);
    });
    return () => {
      live = false;
      setQr(null);
    };
  }, [load, share]);

  if (failed) {
    return (
      <p role="alert" className="text-warning text-[12px]">
        {t('share.qr.failed')}
      </p>
    );
  }
  if (!qr) return null;

  const side = qr.size + QUIET * 2;
  const path = qr.modules
    .map((dark, index) =>
      dark ? `M${(index % qr.size) + QUIET} ${Math.floor(index / qr.size) + QUIET}h1v1h-1z` : '',
    )
    .join('');
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg
        role="img"
        aria-label={t('share.qr.label', { title: share.title })}
        viewBox={`0 0 ${side} ${side}`}
        shapeRendering="crispEdges"
        className="h-40 w-40 rounded-md bg-white text-black"
      >
        <path d={path} fill="currentColor" />
      </svg>
      <figcaption className="text-ink-2 text-[11px]">{t('share.qr.hint')}</figcaption>
    </figure>
  );
}
