import { vi } from 'vitest';
import type { Picture, Webcam, WebcamApi, WebcamError } from '@/features/mirror/webcam';

export const FACETIME: Webcam = { id: 'mac', name: 'FaceTime HD Camera' };
export const PHONE: Webcam = { id: 'phone', name: 'Rani’s iPhone Camera' };
export const USB: Webcam = { id: 'usb', name: 'Logitech BRIO' };

/** Cameras that keep count: `on` holds the ids of those that are running now. */
export function fakeWebcams(cameras: Webcam[] = [FACETIME]) {
  const on = new Set<string>();
  const lost = new Map<string, () => void>();
  let changed: (() => void) | null = null;
  const set: {
    cameras: Webcam[];
    /** Set to make the next openings fail. */
    error: WebcamError | null;
    /** Set to hold the next openings until it is resolved. */
    gate: Promise<void> | null;
  } = { cameras, error: null, gate: null };
  /** What the system takes when no camera is named. */
  const first = cameras[0];
  return Object.assign(set, {
    on,
    unplug(camera: Webcam) {
      set.cameras = set.cameras.filter((one) => one.id !== camera.id);
      on.delete(camera.id);
      lost.get(camera.id)?.();
      changed?.();
    },
    plug(camera: Webcam) {
      set.cameras = [...set.cameras, camera];
      changed?.();
    },
    listening: () => changed !== null,
    api: {
      open: vi.fn(async (id: string | null): Promise<Picture> => {
        await set.gate;
        // As the real one: a plain value, which says what went wrong.

        if (set.error) throw set.error;
        const camera = id === null ? first : set.cameras.find((one) => one.id === id);

        if (!camera) throw (id === null ? 'none' : 'gone') satisfies WebcamError;
        on.add(camera.id);
        return {
          stream: { id: `stream-${camera.id}` } as MediaStream,
          camera,
          stop: () => {
            lost.delete(camera.id);
            on.delete(camera.id);
          },
          onLost: (callback) => void lost.set(camera.id, callback),
        };
      }),
      list: vi.fn(() => Promise.resolve([...set.cameras])),
      onChange: (callback: () => void) => {
        changed = callback;
        return () => {
          changed = null;
        };
      },
    } satisfies WebcamApi,
  });
}
