import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraAccess } from '@/lib/ipc/camera';
import { FACETIME, fakeWebcams, PHONE, USB } from '@/test/webcam';
import { startMirror, type MirrorView } from './session';

let access: CameraAccess;
let answer: CameraAccess;
let views: MirrorView[];
const api = {
  access: vi.fn(() => Promise.resolve(access)),
  ask: vi.fn(() => {
    access = answer;
    return Promise.resolve(access);
  }),
};
const last = () => views[views.length - 1];
/** Lets every step that is ready happen. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const look = (webcams: ReturnType<typeof fakeWebcams>, chosen: string | null = null) =>
  startMirror({ api, webcams: webcams.api, chosen, onView: (view) => views.push(view) });

/** A promise and the way to finish it. */
function gate() {
  let open = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

describe('startMirror', () => {
  beforeEach(() => {
    access = 'granted';
    answer = 'granted';
    views = [];
    vi.clearAllMocks();
  });

  it('shows the picture at once when the camera is allowed, and turns it off at the end', async () => {
    const webcams = fakeWebcams();
    const session = look(webcams);
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: FACETIME, cameras: [FACETIME] });
    expect([...webcams.on]).toEqual(['mac']);
    expect(api.ask).not.toHaveBeenCalled();
    session.end();
    expect(webcams.on.size).toBe(0);
    expect(webcams.listening()).toBe(false);
  });

  it('says what it does before macOS asks, and starts after the answer', async () => {
    access = 'not_determined';
    const webcams = fakeWebcams();
    const session = look(webcams);
    await settle();
    expect(last()).toEqual({ kind: 'intro' });
    expect(api.ask).not.toHaveBeenCalled();
    expect(webcams.api.open).not.toHaveBeenCalled();
    session.ask();
    expect(last()).toEqual({ kind: 'asking' });
    await settle();
    expect(last()).toMatchObject({ kind: 'live' });
  });

  it('never touches the camera when the answer is no', async () => {
    access = 'not_determined';
    answer = 'denied';
    const webcams = fakeWebcams();
    const session = look(webcams);
    await settle();
    session.ask();
    await settle();
    expect(last()).toEqual({ kind: 'problem', problem: 'denied' });
    expect(webcams.api.open).not.toHaveBeenCalled();
  });

  it('does not start when it was closed while macOS asked', async () => {
    access = 'not_determined';
    const webcams = fakeWebcams();
    const session = look(webcams);
    await settle();
    session.ask();
    session.end();
    await settle();
    expect(webcams.api.open).not.toHaveBeenCalled();
    expect(last()).toEqual({ kind: 'asking' });
  });

  it('turns off a camera that comes on after the mirror was closed', async () => {
    const webcams = fakeWebcams();
    const slow = gate();
    webcams.gate = slow.promise;
    const session = look(webcams);
    await settle();
    session.end();
    slow.open();
    await settle();
    expect(webcams.api.open).toHaveBeenCalledOnce();
    expect(webcams.on.size).toBe(0);
    expect(views.some((view) => view.kind === 'live')).toBe(false);
  });

  it('turns the camera off when it is closed while the list is read', async () => {
    const webcams = fakeWebcams();
    webcams.api.list.mockReturnValueOnce(new Promise(() => {}));
    const session = look(webcams);
    await settle();
    expect([...webcams.on]).toEqual(['mac']);
    session.end();
    expect(webcams.on.size).toBe(0);
  });

  it('leaves a phone the system took for the camera of the Mac', async () => {
    const webcams = fakeWebcams([PHONE, FACETIME]);
    look(webcams);
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: FACETIME });
    expect([...webcams.on]).toEqual(['mac']);
  });

  it('starts with the camera chosen last time', async () => {
    const webcams = fakeWebcams([FACETIME, USB]);
    look(webcams, USB.name);
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: USB });
    expect([...webcams.on]).toEqual(['usb']);
  });

  it('has one camera on at a time, also when another is chosen twice in a row', async () => {
    const webcams = fakeWebcams([FACETIME, USB, PHONE]);
    const session = look(webcams);
    await settle();
    session.choose(USB);
    expect(webcams.on.size).toBe(0);
    session.choose(PHONE);
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: PHONE });
    expect([...webcams.on]).toEqual(['phone']);
  });

  it('says so when the camera is unplugged, and finds another one', async () => {
    const webcams = fakeWebcams([FACETIME, USB]);
    const session = look(webcams, USB.name);
    await settle();
    webcams.unplug(USB);
    await settle();
    expect(last()).toEqual({ kind: 'problem', problem: 'gone' });
    session.retry();
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: FACETIME });
  });

  it('offers a camera that is plugged in while it is on', async () => {
    const webcams = fakeWebcams();
    look(webcams);
    await settle();
    webcams.plug(USB);
    await settle();
    expect(last()).toMatchObject({ kind: 'live', camera: FACETIME, cameras: [FACETIME, USB] });
  });

  it.each(['none', 'busy', 'failed'] as const)('says %s, and can try again', async (error) => {
    const webcams = fakeWebcams();
    webcams.error = error;
    const session = look(webcams);
    await settle();
    expect(last()).toEqual({ kind: 'problem', problem: error });
    webcams.error = null;
    session.retry();
    await settle();
    expect(last()).toMatchObject({ kind: 'live' });
  });

  it('asks macOS why when the web view was refused', async () => {
    const webcams = fakeWebcams();
    webcams.error = 'refused';
    api.access.mockResolvedValueOnce('granted').mockResolvedValueOnce('denied');
    look(webcams);
    await settle();
    expect(last()).toEqual({ kind: 'problem', problem: 'denied' });
  });

  it('does nothing any more after the end', async () => {
    const webcams = fakeWebcams();
    const session = look(webcams);
    await settle();
    session.end();
    const before = views.length;
    session.choose(FACETIME);
    session.retry();
    session.ask();
    await settle();
    expect(views).toHaveLength(before);
    expect(webcams.on.size).toBe(0);
  });
});
