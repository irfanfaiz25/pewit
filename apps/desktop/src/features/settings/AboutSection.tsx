import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { About, AboutApi } from '@/lib/ipc/about';
import { LastStopNotice } from './LastStopNotice';

/** The version and where things are, and the two things Pewit uses the network for, said plainly. */
export function AboutSection({ api }: { api: AboutApi }) {
  const { t } = useTranslation();
  const [about, setAbout] = useState<About | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .about()
      .then((next) => {
        if (active) setAbout(next);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [api]);

  return (
    <section
      aria-labelledby="about-title"
      className="bg-card border-line flex flex-col gap-3 rounded-xl border p-4"
    >
      <div>
        <h3 id="about-title" className="text-[14px] font-medium">
          {t('settings.about.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">{t('app.tagline')}</p>
      </div>
      {failed && (
        <p role="alert" className="text-warning text-[12px]">
          {t('settings.about.failed')}
        </p>
      )}
      {about && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
          <dt className="text-ink-2">{t('settings.about.version')}</dt>
          <dd className="font-mono">
            {about.name} {about.version}
            {about.development && (
              <span className="text-ink-2"> · {t('settings.about.development')}</span>
            )}
          </dd>
          <dt className="text-ink-2">{t('settings.about.dataDir')}</dt>
          <dd className="font-mono break-all select-text">{about.dataDir}</dd>
          <dt className="text-ink-2">{t('settings.about.logs')}</dt>
          <dd className="select-text">
            <span>{t('settings.about.reports', { count: about.crashReports })}</span>
            <span className="text-ink-2 block font-mono break-all">{about.logsDir}</span>
          </dd>
          <dt className="text-ink-2">{t('settings.about.docsDir')}</dt>
          <dd className="font-mono break-all select-text">{about.docsDir}</dd>
        </dl>
      )}
      <LastStopNotice api={api} />
      <p className="text-ink-2 text-[12px]">{t('settings.about.privacy')}</p>
    </section>
  );
}
