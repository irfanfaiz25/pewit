import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACETIME, PHONE, USB } from '@/test/webcam';
import { pageWebcams, pickCamera, webcamError } from './webcam';

const DESK = { id: 'desk', name: 'MacBook Pro Desk View Camera' };

describe('pickCamera', () => {
  it('takes the camera of the Mac before a phone, the desk and a cable', () => {
    expect(pickCamera([PHONE, DESK, USB, FACETIME], null)).toBe(FACETIME);
    expect(pickCamera([PHONE, { id: 'id', name: 'Kamera MacBook Pro' }], null)?.id).toBe('id');
  });

  it('takes the one chosen before, whatever it is, while it is there', () => {
    expect(pickCamera([FACETIME, PHONE], PHONE.name)).toBe(PHONE);
    expect(pickCamera([FACETIME, USB], PHONE.name)).toBe(FACETIME);
  });

  it('takes what there is on a Mac without a camera of its own', () => {
    expect(pickCamera([PHONE, USB], null)).toBe(USB);
    expect(pickCamera([PHONE], null)).toBe(PHONE);
    expect(pickCamera([], null)).toBeNull();
  });
});

describe('webcamError', () => {
  it.each([
    ['NotAllowedError', 'refused'],
    ['NotFoundError', 'none'],
    ['OverconstrainedError', 'gone'],
    ['NotReadableError', 'busy'],
    ['TypeError', 'failed'],
  ])('reads %s as %s', (name, meaning) => {
    expect(webcamError(new DOMException('', name))).toBe(meaning);
  });
});

describe('pageWebcams', () => {
  afterEach(() => vi.unstubAllGlobals());

  const track = () => ({
    label: 'FaceTime HD Camera',
    onended: null as (() => void) | null,
    stop: vi.fn(),
    getSettings: () => ({ deviceId: 'mac' }),
  });
  const stub = (mediaDevices: unknown) => vi.stubGlobal('navigator', { mediaDevices });

  it('asks for a picture and never for sound, and stops every track', async () => {
    const one = track();
    const getUserMedia = vi.fn((asked: MediaStreamConstraints) => {
      void asked;
      return Promise.resolve({ getVideoTracks: () => [one], getTracks: () => [one] });
    });
    stub({ getUserMedia });
    const picture = await pageWebcams.open('mac');
    expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({
      audio: false,
      video: { deviceId: { exact: 'mac' } },
    });
    expect(picture.camera).toEqual(FACETIME);
    const lost = vi.fn();
    picture.onLost(lost);
    one.onended?.();
    expect(lost).toHaveBeenCalledOnce();
    picture.stop();
    expect(one.stop).toHaveBeenCalledOnce();
    expect(one.onended).toBeNull();
  });

  it('says what went wrong, also in a page that has no cameras at all', async () => {
    stub({ getUserMedia: () => Promise.reject(new DOMException('', 'NotReadableError')) });
    await expect(pageWebcams.open(null)).rejects.toBe('busy');
    stub(undefined);
    await expect(pageWebcams.open(null)).rejects.toBe('failed');
    await expect(pageWebcams.list()).resolves.toEqual([]);
    pageWebcams.onChange(() => {})();
  });

  it('lists only cameras that have a name', async () => {
    stub({
      enumerateDevices: () =>
        Promise.resolve([
          { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
          { kind: 'videoinput', deviceId: '', label: '' },
          { kind: 'videoinput', deviceId: 'mac', label: 'FaceTime HD Camera' },
        ]),
    });
    await expect(pageWebcams.list()).resolves.toEqual([FACETIME]);
  });
});

describe('the camera in the code', () => {
  const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  });
  const using = (words: RegExp) =>
    Object.keys(sources).filter(
      (path) => !/\.test\.tsx?$/.test(path) && words.test(sources[path] ?? ''),
    );

  // The web view lets every window use a camera macOS allowed (`SECURITY.md`), so our code must not.
  it('is used in one place, and no frame is taken from it', () => {
    expect(using(/\.getUserMedia\(/)).toEqual(['/src/features/mirror/webcam.ts']);
    expect(using(/MediaRecorder|ImageCapture|captureStream|MediaStreamTrackProcessor/)).toEqual([]);
  });
});
