import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AboutApi, LastStop } from '@/lib/ipc/about';

const BUTTON = 'border-line bg-raised h-7 shrink-0 rounded-md border px-3 text-[12px] font-medium';

/**
 * That a run of Pewit did not end by itself, and the report about it (21A). The person reads the text before it is copied;
 * nothing is sent.
 */
export function LastStopNotice({ api }: { api: Pick<AboutApi, 'lastStop' | 'copy'> }) {
  const { t, i18n } = useTranslation();
  const [stop, setStop] = useState<LastStop | null>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const id = useId();

  useEffect(() => {
    let active = true;
    api
      .lastStop()
      .then((found) => active && setStop(found))
      // Without an answer there is nothing to tell.
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api]);

  if (!stop) return null;
  const { report } = stop;
  const when = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(stop.at));
  const copy = async (text: string) => setCopied(await api.copy(text).catch(() => false));

  return (
    <div className="bg-sunken flex flex-col gap-2 rounded-lg p-3 text-[12px]">
      <p className="font-medium">{t('settings.about.stop.title', { when })}</p>
      <p className="text-ink-2">{t(`settings.about.stop.${report ? 'report' : 'none'}`)}</p>
      {report && (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={shown}
              aria-controls={id}
              onClick={() => setShown(!shown)}
              className={BUTTON}
            >
              {t(`settings.about.stop.${shown ? 'hide' : 'show'}`)}
            </button>
            {shown && (
              <button type="button" onClick={() => void copy(report)} className={BUTTON}>
                {t('settings.about.stop.copy')}
              </button>
            )}
            <span role="status" className={copied === false ? 'text-warning' : 'text-ink-2'}>
              {copied !== null && t(`settings.about.stop.${copied ? 'copied' : 'failed'}`)}
            </span>
          </div>
          <pre
            id={id}
            hidden={!shown}
            // Longer than its box, so the keyboard must be able to scroll it.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            aria-label={t('settings.about.stop.label')}
            className="border-line max-h-56 overflow-auto rounded-md border p-2 font-mono text-[11px] leading-4 whitespace-pre select-text"
          >
            {report}
          </pre>
        </>
      )}
    </div>
  );
}
