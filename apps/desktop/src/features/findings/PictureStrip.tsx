import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import type { Recording } from '@/lib/ipc/findings';
import { lengthOf } from './recording/time';
import { usePicture } from './usePicture';

export interface StripPicture {
  id: string;
  /** Changes with what is drawn on it. */
  version: string;
  /** The recording it is the first picture of. */
  recording?: Recording | null;
}

interface PictureStripProps {
  pictures: readonly StripPicture[];
  /** The id of the one that is shown large. */
  shown: string;
  /** The small copy of a picture. */
  load: (pictureId: string) => Promise<string>;
  onShow: (id: string) => void;
  /** Whether it has a new picture, which gets a badge. */
  isNew?: (id: string) => boolean;
  /** To another place, from 0. Without it the order is fixed. */
  onMove?: (id: string, to: number) => void;
  onRemove?: (id: string) => void;
  /** What comes after the last one. */
  children?: ReactNode;
}

/**
 * The pictures of a finding, small and in their order (D-176). The arrow keys go from one to the next; where the order can be
 * changed, ⌥ with an arrow key or a drag moves one, and Delete removes it.
 */
export function PictureStrip({
  pictures,
  shown,
  load,
  onShow,
  isNew,
  onMove,
  onRemove,
  children,
}: PictureStripProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLUListElement>(null);
  /** The one the keyboard went to. A picture that moved is taken out of the page for a moment and loses the focus. */
  const focusNext = useRef<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  useLayoutEffect(() => {
    const id = focusNext.current;
    if (id === null) return;
    focusNext.current = null;
    list.current?.querySelector<HTMLElement>(`[data-picture="${id}"]`)?.focus();
  });

  const onKeyDown = (event: KeyboardEvent, id: string, at: number) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      if (event.altKey) {
        if (!onMove || !pictures[at + step]) return;
        focusNext.current = id;
        onMove(id, at + step);
        return;
      }
      const next = pictures[at + step];
      if (!next) return;
      focusNext.current = next.id;
      onShow(next.id);
    } else if (onRemove && (event.key === 'Backspace' || event.key === 'Delete')) {
      event.preventDefault();
      onRemove(id);
    }
  };

  return (
    <ul
      ref={list}
      aria-label={t('findings.pictures.label')}
      className="flex shrink-0 flex-wrap gap-2 p-0.5"
    >
      {pictures.map((picture, at) => {
        const { id, recording } = picture;
        const time = recording && lengthOf(recording.ms);
        const number = t('findings.pictures.at', { at: at + 1, count: pictures.length });
        const place = time ? t('findings.recording.with', { place: number, time }) : number;
        return (
          <li
            key={id}
            draggable={onMove !== undefined}
            onDragStart={(event) => {
              event.dataTransfer.setData('text/plain', String(at + 1));
              event.dataTransfer.effectAllowed = 'move';
              setDragged(id);
            }}
            onDragOver={(event) => {
              if (dragged === null) return;
              event.preventDefault();
              setOver(id);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(event) => {
              if (dragged === null) return;
              event.preventDefault();
              if (dragged !== id) onMove?.(dragged, at);
              setDragged(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragged(null);
              setOver(null);
            }}
            className={over === id && dragged !== id ? 'outline-clay rounded-md outline-2' : ''}
          >
            <button
              type="button"
              data-picture={id}
              aria-label={isNew?.(id) ? t('findings.pictures.atNew', { place }) : place}
              aria-current={id === shown ? 'true' : undefined}
              title={onMove && t('findings.pictures.moveTip')}
              onClick={(event) => {
                onShow(id);
                // WebKit does not focus what is clicked, and the keys go on from here.
                event.currentTarget.focus();
              }}
              onKeyDown={(event) => onKeyDown(event, id, at)}
              className="strip-picture"
            >
              <Thumb picture={picture} load={load} />
              {time ? (
                <span className="strip-length tabular-nums">
                  <Icon name="play" fill="currentColor" className="h-2 w-2" />
                  {time}
                </span>
              ) : (
                <span className="strip-number">{at + 1}</span>
              )}
              {isNew?.(id) && <span className="strip-new">{t('findings.pictures.new')}</span>}
            </button>
          </li>
        );
      })}
      {children && <li>{children}</li>}
    </ul>
  );
}

function Thumb({ picture, load }: { picture: StripPicture; load: PictureStripProps['load'] }) {
  const src = usePicture(load, picture.id, picture.version);
  return src ? <img src={src} alt="" draggable={false} /> : null;
}
