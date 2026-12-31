import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { zoomOn, type Room, type Zoom } from '@viewer/zoom';
import { IconButton } from '@/components/ui/IconButton';
import type { ZoomApi, ZoomShown } from '@/lib/ipc/zoom';

/** One picture on show: its address, or `null` when it could not be opened. */
interface Loaded {
  at: number;
  src: string | null;
}

const START: Room = { zoom: 1, larger: true, smaller: false };

/**
 * A picture of a finding, as large as its window allows (D-203). How it is zoomed and moved is the same code as on the
 * developer's page (`services/share/viewer/zoom.ts`).
 */
export function ZoomView({ api }: { api: ZoomApi }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<ZoomShown | null>(null);
  const [at, setAt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [room, setRoom] = useState(START);
  const main = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const zoom = useRef<Zoom | null>(null);
  const count = shown?.names.length ?? 0;
  const picture = loaded?.at === at ? loaded : null;

  const close = useCallback((back: boolean) => void api.close(at, back), [api, at]);
  const turn = useCallback(
    (by: number) => count > 1 && setAt((now) => (now + by + count) % count),
    [count],
  );

  useEffect(() => {
    main.current?.focus();
    let gone = false;
    api.shown().then(
      (all) => {
        if (gone) return;
        setShown(all);
        setAt(all.at);
      },
      // Nothing to show, so nothing to stay open for.
      () => !gone && void api.close(0, true),
    );
    return () => {
      gone = true;
    };
  }, [api]);

  useEffect(() => {
    if (!stage.current || !image.current) return;
    const made = zoomOn(stage.current, image.current, setRoom);
    zoom.current = made;
    return () => {
      zoom.current = null;
      made.stop();
    };
  }, []);

  useEffect(() => {
    if (!shown) return;
    let gone = false;
    api.picture(at).then(
      (src) => !gone && setLoaded({ at, src }),
      () => !gone && setLoaded({ at, src: null }),
    );
    return () => {
      gone = true;
    };
  }, [api, shown, at]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
        return;
      }
      if (zoom.current?.key(event)) return;
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (by !== undefined) {
        event.preventDefault();
        turn(by);
      } else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
        // Space opened it from the card, and closes it, as in the Finder.
        event.preventDefault();
        if (!event.repeat) close(true);
      }
    };
    // The person went on in another window or app: it does not stay on top of that.
    const onBlur = () => close(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [close, turn]);

  const name = shown?.names[at] ?? '';
  const size = t('findings.zoom.size', { percent: Math.round(room.zoom * 100) });
  return (
    <main
      ref={main}
      tabIndex={-1}
      className="zoom-view"
      aria-label={t('findings.zoom.label', { title: shown?.title || t('findings.untitled') })}
    >
      <header className="flex shrink-0 items-center gap-1 px-4 py-2">
        <div className="mr-auto min-w-0">
          <p className="truncate text-[14px] font-semibold">
            {shown?.title || t('findings.untitled')}
          </p>
          <p role="status" className="text-ink-2 truncate text-[12px] tabular-nums">
            {picture?.src ? `${name}, ${size}` : name}
          </p>
        </div>
        {count > 1 && (
          <>
            <IconButton
              icon="chevronLeft"
              label={t('findings.zoom.previous')}
              tip={`${t('findings.zoom.previous')} (←)`}
              onClick={() => turn(-1)}
            />
            <IconButton
              icon="chevronRight"
              label={t('findings.zoom.next')}
              tip={`${t('findings.zoom.next')} (→)`}
              onClick={() => turn(1)}
              className="mr-3"
            />
          </>
        )}
        <IconButton
          icon="minus"
          label={t('findings.zoom.smaller')}
          tip={`${t('findings.zoom.smaller')} (⌘−)`}
          // Not `disabled`: the focus would be lost at the last stop.
          aria-disabled={!room.smaller}
          onClick={() => zoom.current?.step(-1)}
          className="aria-disabled:opacity-40"
        />
        <IconButton
          icon="plus"
          label={t('findings.zoom.larger')}
          tip={`${t('findings.zoom.larger')} (⌘+)`}
          aria-disabled={!room.larger}
          onClick={() => zoom.current?.step(1)}
          className="aria-disabled:opacity-40"
        />
        <IconButton
          icon="fit"
          label={t('findings.zoom.fit')}
          tip={`${t('findings.zoom.fit')} (0)`}
          aria-disabled={!room.smaller}
          onClick={() => zoom.current?.fit()}
          className="mr-3 aria-disabled:opacity-40"
        />
        <IconButton
          icon="close"
          label={t('findings.zoom.close')}
          tip={`${t('findings.zoom.close')} (Esc)`}
          onClick={() => close(true)}
        />
      </header>
      <div ref={stage} className="zoom-stage">
        <img
          ref={image}
          src={picture?.src ?? undefined}
          alt={name}
          draggable={false}
          hidden={!picture?.src}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
            zoom.current?.show({ width, height })
          }
          onError={() => setLoaded({ at, src: null })}
        />
        {picture?.src === null && (
          <p className="text-ink-2 absolute inset-0 grid place-items-center text-[13px]">
            {t('findings.pictureGone')}
          </p>
        )}
      </div>
    </main>
  );
}
