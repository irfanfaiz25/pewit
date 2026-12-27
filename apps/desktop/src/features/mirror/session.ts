import type { CameraAccess, CameraApi } from '@/lib/ipc/camera';
import { pickCamera, type Picture, type Webcam, type WebcamApi, type WebcamError } from './webcam';

export type MirrorProblem = 'denied' | 'restricted' | Exclude<WebcamError, 'refused'>;

/** What the mirror shows. */
export type MirrorView =
  /** Before anything is known, and while a camera starts. */
  | { kind: 'starting' }
  /** macOS was never asked: our own sentence first. */
  | { kind: 'intro' }
  /** The question of macOS is on the screen. */
  | { kind: 'asking' }
  | { kind: 'live'; stream: MediaStream; camera: Webcam; cameras: readonly Webcam[] }
  | { kind: 'problem'; problem: MirrorProblem };

export interface MirrorSession {
  /** Lets macOS ask for the camera, then starts it. */
  ask(): void;
  /** Tries again after a problem. */
  retry(): void;
  choose(camera: Webcam): void;
  /** Turns the camera off for good, also one that is still on its way. */
  end(): void;
}

interface SessionOptions {
  api: Pick<CameraApi, 'access' | 'ask'>;
  webcams: WebcamApi;
  /** The name of the camera chosen last time. */
  chosen: string | null;
  onView: (view: MirrorView) => void;
}

/**
 * One look in the mirror (20F, D-170): from the click that opens it to `end`. It holds at most one camera, and every step
 * checks that it is still wanted: a camera that comes on after the mirror was closed, or after another was chosen, is
 * turned off at once.
 */
export function startMirror({ api, webcams, chosen, onView }: SessionOptions): MirrorSession {
  let picture: Picture | null = null;
  let wanted = chosen;
  let over = false;
  /** Counts the starts; a step of an older one has nothing to say any more. */
  let turn = 0;

  const release = () => {
    turn += 1;
    picture?.stop();
    picture = null;
  };
  const fail = (problem: MirrorProblem) => {
    release();
    onView({ kind: 'problem', problem });
  };

  /** Turns a camera on, or gives null when it is not wanted any more. */
  const open = async (id: string | null, mine: number): Promise<Picture | null> => {
    const next = await webcams.open(id);
    if (mine === turn) return next;
    next.stop();
    return null;
  };

  const live = (next: Picture, cameras: readonly Webcam[]) => {
    picture = next;
    next.onLost(() => fail('gone'));
    onView({ kind: 'live', stream: next.stream, camera: next.camera, cameras });
  };

  const start = async (id: string | null) => {
    release();
    const mine = turn;
    onView({ kind: 'starting' });
    try {
      let next = await open(id, mine);
      if (!next) return;
      // Held from here on, so that `release` turns it off whatever happens while the list is read.
      picture = next;
      // A list that cannot be read costs only the choice.
      const cameras = await webcams.list().catch(() => []);
      if (mine !== turn) return;
      // Names are known only now. The system may have taken the phone or the desk camera.
      const best = id === null ? pickCamera(cameras, wanted) : null;
      if (best && best.name !== next.camera.name) {
        next.stop();
        picture = null;
        next = await open(best.id, mine);
        if (!next) return;
      }
      live(next, cameras);
    } catch (error) {
      if (mine === turn) await explain(error, mine);
    }
  };

  const explain = async (error: unknown, mine: number) => {
    if (error !== 'refused') {
      fail(typeof error === 'string' ? (error as MirrorProblem) : 'failed');
      return;
    }
    // Refused between two looks, or by the web view: macOS knows which.
    const access = await api.access().catch(() => null);
    if (mine === turn) fail(access === 'denied' || access === 'restricted' ? access : 'failed');
  };

  const follow = (access: CameraAccess) => {
    if (access === 'granted') void start(null);
    else if (access === 'not_determined') onView({ kind: 'intro' });
    else fail(access);
  };

  /** Reads the permission (or asks for it), then goes on, unless the mirror was closed meanwhile. */
  const check = async (read: () => Promise<CameraAccess>) => {
    release();
    const mine = turn;
    const access = await read().catch(() => null);
    if (mine !== turn) return;
    if (access) follow(access);
    else fail('failed');
  };

  const stopListening = webcams.onChange(() => {
    const now = picture;
    if (!now) return;
    void webcams
      .list()
      .then((cameras) => {
        if (picture !== now) return;
        onView({ kind: 'live', stream: now.stream, camera: now.camera, cameras });
      })
      .catch(() => {});
  });

  onView({ kind: 'starting' });
  void check(api.access);

  return {
    ask: () => {
      if (over) return;
      onView({ kind: 'asking' });
      void check(api.ask);
    },
    retry: () => {
      if (over) return;
      onView({ kind: 'starting' });
      void check(api.access);
    },
    choose: (camera) => {
      if (over) return;
      wanted = camera.name;
      void start(camera.id);
    },
    end: () => {
      over = true;
      stopListening();
      release();
    },
  };
}
