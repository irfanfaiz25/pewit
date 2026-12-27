/** A camera of this Mac. */
export interface Webcam {
  id: string;
  /** The name macOS gives it. */
  name: string;
}

/** A camera that is on. */
export interface Picture {
  stream: MediaStream;
  camera: Webcam;
  /** Turns the camera off. */
  stop(): void;
  /** Called when the camera stops by itself: it was unplugged, or macOS took it away. Not after `stop`. */
  onLost(callback: () => void): void;
}

/** Why there is no picture. */
export type WebcamError = 'refused' | 'none' | 'busy' | 'gone' | 'failed';

export interface WebcamApi {
  /** Turns a camera on: the one with this id, or the one the system would take. Rejects with a `WebcamError`. */
  open(id: string | null): Promise<Picture>;
  /** Every camera there is. Names are known only once a camera has been on. */
  list(): Promise<Webcam[]>;
  /** A camera was plugged in or out. Returns the way to stop listening. */
  onChange(callback: () => void): () => void;
}

/** What the browser's names for a failure mean here. */
export function webcamError(error: unknown): WebcamError {
  switch (error instanceof Error || error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'refused';
    case 'NotFoundError':
      return 'none';
    case 'OverconstrainedError':
      return 'gone';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'failed';
  }
}

/** A camera in the Mac itself or in its display, by the names Apple gives them in every language. */
const BUILT_IN = /facetime|macbook|imac|studio display|built-?in/i;
/** Cameras that would wake a phone, or that show the desk and not the face. */
const NOT_A_FACE = /iphone|ipad|desk ?view/i;

/** The camera to look into: the one chosen before, then the Mac's own, then the first that shows a face. */
export function pickCamera(cameras: readonly Webcam[], chosen: string | null): Webcam | null {
  const faces = cameras.filter((camera) => !NOT_A_FACE.test(camera.name));
  return (
    cameras.find((camera) => camera.name === chosen) ??
    faces.find((camera) => BUILT_IN.test(camera.name)) ??
    faces[0] ??
    cameras[0] ??
    null
  );
}

/** The cameras through the web view (`getUserMedia`). Never asks for sound. */
export const pageWebcams: WebcamApi = {
  async open(id) {
    // Absent outside a secure page; an ordinary failure for the person.
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    if (!devices) throw 'failed' satisfies WebcamError;
    let stream: MediaStream;
    try {
      stream = await devices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          ...(id === null ? {} : { deviceId: { exact: id } }),
        },
      });
    } catch (error) {
      throw webcamError(error);
    }
    const [track] = stream.getVideoTracks();
    if (!track) throw 'failed' satisfies WebcamError;
    return {
      stream,
      camera: { id: track.getSettings().deviceId ?? id ?? '', name: track.label },
      stop: () => {
        track.onended = null;
        stream.getTracks().forEach((one) => one.stop());
      },
      onLost: (callback) => {
        track.onended = callback;
      },
    };
  },
  async list() {
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    const found = (await devices?.enumerateDevices()) ?? [];
    return found
      .filter((device) => device.kind === 'videoinput' && device.deviceId && device.label)
      .map((device) => ({ id: device.deviceId, name: device.label }));
  },
  onChange(callback) {
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    devices?.addEventListener('devicechange', callback);
    return () => devices?.removeEventListener('devicechange', callback);
  },
};
