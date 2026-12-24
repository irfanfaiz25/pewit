import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import { useReducedMotion } from '@/lib/motion';
import { MUSIC_STYLES, type MusicPrefs, type MusicStyle, type Track } from '@/lib/ipc/music';
import { MusicPill } from './MusicViews';
import type { Frame } from './scene';
import type { Music } from './useMusic';

/** The pill of a floating notch, so the middle can be seen too. */
const PREVIEW: Frame = { width: 176, height: 32, radius: 16, topRadius: 16, ear: 0 };
const nothing = { art: null, act: () => Promise.resolve(false) };

/** A made-up track, a third of the way in, for the pictures of the looks. */
const sample = (title: string, artist: string): Track => ({
  id: 'sample',
  title,
  artist,
  album: '',
  source: '',
  durationMs: 180_000,
  positionMs: 62_000,
  atMs: 0,
  rate: 0,
  playing: true,
  artId: null,
  canPlayPause: false,
  canNext: false,
  canPrevious: false,
  canSeek: false,
});

/** The looks as radio cards, each drawn by the look itself. */
function LookPicker({
  value,
  onChange,
}: {
  value: MusicStyle;
  onChange: (style: MusicStyle) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const track = sample(t('settings.music.sample.title'), t('settings.music.sample.artist'));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-[14px] font-medium">{t('settings.music.style.label')}</legend>
      <p className="text-ink-2 text-[12px]">{t('settings.music.style.hint')}</p>
      <div className="flex flex-col gap-2">
        {MUSIC_STYLES.map((style) => (
          <label
            key={style}
            className={`focus-within:outline-clay flex items-center gap-4 rounded-lg border p-3 focus-within:outline-2 focus-within:outline-offset-2 ${
              value === style ? 'border-clay bg-clay-soft' : 'border-line bg-card'
            }`}
          >
            <input
              type="radio"
              name="music-style"
              value={style}
              checked={value === style}
              onChange={() => onChange(style)}
              aria-describedby={`music-style-${style}`}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className="bg-notch relative block shrink-0 overflow-hidden rounded-full"
              style={{ width: PREVIEW.width, height: PREVIEW.height }}
            >
              <MusicPill
                music={nothing}
                track={track}
                style={style}
                frame={PREVIEW}
                shown
                reducedMotion={reducedMotion}
                middleSeen
              />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">
                {t(`settings.music.style.${style}`)}
              </span>
              <span id={`music-style-${style}`} className="text-ink-2 block text-[12px]">
                {t(`settings.music.style.${style}Hint`)}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Settings → Music (D-143): the switch, off by default, what is read, the look, and the message on a new track. */
export function MusicSection({ music }: { music: Music }) {
  const { t } = useTranslation();
  const { state, failed, setPrefs } = music;
  const prefs = state?.prefs;
  const change = (part: Partial<MusicPrefs>) => {
    if (prefs) void setPrefs({ ...prefs, ...part });
  };

  return (
    <section aria-labelledby="music-title" className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="music-title" className="text-[14px] font-medium">
            {t('settings.music.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.music.hint')}</p>
        </div>
        <Switch
          label={t('settings.music.switch')}
          checked={prefs?.enabled ?? false}
          disabled={!prefs}
          onChange={(enabled) => change({ enabled })}
        />
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.music.privacy')}</p>
      {prefs?.enabled && state?.status === 'starting' && (
        <p role="status" className="text-ink-2 text-[12px]">
          {t('settings.music.starting')}
        </p>
      )}
      {prefs?.enabled && state?.status === 'unavailable' && (
        <div className="bg-sunken flex items-center justify-between gap-3 rounded-lg p-3">
          <p role="status" className="text-[12px]">
            {t('settings.music.unavailable')}
          </p>
          <button
            type="button"
            onClick={() => change({ enabled: true })}
            className="border-line bg-raised h-7 shrink-0 rounded-md border px-3 text-[12px] font-medium"
          >
            {t('settings.music.retry')}
          </button>
        </div>
      )}
      {prefs && (
        <>
          <LookPicker value={prefs.style} onChange={(style) => change({ style })} />
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[14px] font-medium">{t('settings.music.announce.label')}</p>
              <p className="text-ink-2 text-[12px]">{t('settings.music.announce.hint')}</p>
            </div>
            <Switch
              label={t('settings.music.announce.label')}
              checked={prefs.announce}
              onChange={(announce) => change({ announce })}
            />
          </div>
        </>
      )}
      {failed && (
        <p role="alert" className="text-warning text-[12px]">
          {t('settings.music.failed')}
        </p>
      )}
    </section>
  );
}
