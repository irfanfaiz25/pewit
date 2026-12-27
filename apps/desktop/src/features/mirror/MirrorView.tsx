import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { PillButton } from '@/components/ui/PillButton';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { CameraApi } from '@/lib/ipc/camera';
import { startMirror, type MirrorSession, type MirrorView as View } from './session';
import type { Mirror } from './useMirror';
import type { WebcamApi } from './webcam';

interface MirrorViewProps {
  mirror: Mirror;
  api: CameraApi;
  webcams: WebcamApi;
}

/**
 * How long one look lasts at most. A picture that plays keeps the display awake, so a mirror that was left open would never
 * be stopped by a dark display.
 */
export const LONGEST_LOOK_MS = 5 * 60_000;

/** A round button that stays readable on any picture. */
const ON_PICTURE =
  'bg-notch/70 hover:bg-notch text-ink grid h-8 w-8 cursor-default place-items-center rounded-full transition-colors';

/**
 * The mirror (20F, D-170): the person as they see themselves, over the whole body of the open panel. The camera is on only
 * while this is on the page: whatever takes it away (the button, Esc, the panel, a lock) turns the camera off.
 */
export function MirrorView({ mirror, api, webcams }: MirrorViewProps) {
  const { t } = useTranslation();
  const { setOpen, setAsking, setCamera } = mirror;
  const [view, setView] = useState<View>({ kind: 'starting' });
  const session = useRef<MirrorSession | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  /** Only the camera of the moment it opens counts; choosing another goes through the session. */
  const chosen = useRef(mirror.camera);

  useEffect(() => {
    const started = startMirror({
      api,
      webcams,
      chosen: chosen.current,
      onView: (next) => {
        setAsking(next.kind === 'asking');
        setView(next);
      },
    });
    session.current = started;
    // The page itself goes away (a reload, the end of Pewit) without React taking this down.
    window.addEventListener('pagehide', started.end);
    return () => {
      window.removeEventListener('pagehide', started.end);
      started.end();
      session.current = null;
    };
  }, [api, webcams, setAsking]);

  useEffect(() => {
    const timer = setTimeout(() => setOpen(false), LONGEST_LOOK_MS);
    return () => clearTimeout(timer);
  }, [setOpen]);

  // The keyboard goes to the way out, and back to where it was.
  useEffect(() => {
    const before = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, []);
  useEscapeLayer(() => setOpen(false));

  return (
    <section
      aria-label={t('mirror.title')}
      className="bg-notch absolute inset-0 z-20 overflow-hidden"
    >
      {view.kind === 'live' ? (
        <Reflection key={view.stream.id} stream={view.stream} />
      ) : (
        <Words
          view={view}
          onAsk={() => session.current?.ask()}
          onRetry={() => session.current?.retry()}
          onSettings={() => void api.openSettings().catch(() => {})}
        />
      )}
      <div className="absolute top-3 right-4 flex items-center gap-2">
        {view.kind === 'live' && view.cameras.length > 1 && (
          <DropdownMenu
            label={t('mirror.choose')}
            title={t('mirror.choose')}
            className={ON_PICTURE}
            items={view.cameras.map((camera) => ({
              key: camera.id,
              label: camera.name,
              checked: camera.id === view.camera.id,
              onSelect: () => {
                setCamera(camera.name);
                session.current?.choose(camera);
              },
            }))}
          >
            <Icon name="switchCamera" />
          </DropdownMenu>
        )}
        <button
          ref={closeButton}
          type="button"
          aria-label={t('mirror.close')}
          title={t('mirror.close')}
          onClick={() => setOpen(false)}
          className={ON_PICTURE}
        >
          <Icon name="close" />
        </button>
      </div>
    </section>
  );
}

/** The picture, the other way round as in a mirror. It comes in when there is something to see. */
function Reflection({ stream }: { stream: MediaStream }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const node = video.current;
    if (!node) return;
    node.srcObject = stream;
    // `autoplay` does it too; a refusal leaves the still first picture.
    void Promise.resolve(node.play()).catch(() => {});
    return () => {
      node.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={video}
      aria-label={t('mirror.picture')}
      autoPlay
      muted
      playsInline
      disablePictureInPicture
      onLoadedData={() => setSeen(true)}
      className={`h-full w-full -scale-x-100 object-cover transition-opacity ${seen ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}

/** Everything the mirror says instead of a picture: what it does, what it waits for, what is wrong. */
function Words({
  view,
  onAsk,
  onRetry,
  onSettings,
}: {
  view: Exclude<View, { kind: 'live' }>;
  onAsk: () => void;
  onRetry: () => void;
  onSettings: () => void;
}) {
  const { t } = useTranslation();
  const problem = view.kind === 'problem' ? view.problem : null;
  const words = problem ? t(`mirror.problem.${problem}`) : t(`mirror.${view.kind}`);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-10">
      <p role="status" className="max-w-[400px] text-center text-[14px]">
        {words}
      </p>
      {view.kind === 'intro' && (
        <PillButton tone="ember" onClick={onAsk}>
          {t('mirror.allow')}
        </PillButton>
      )}
      {problem === 'denied' && (
        <PillButton tone="ember" onClick={onSettings}>
          {t('mirror.settings')}
        </PillButton>
      )}
      {problem && problem !== 'denied' && problem !== 'restricted' && (
        <PillButton onClick={onRetry}>{t('mirror.retry')}</PillButton>
      )}
    </div>
  );
}
