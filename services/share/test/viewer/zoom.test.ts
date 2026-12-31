import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_ZOOM, fitOf, held, stepFrom, zoomOn, zoomedAt } from '../../viewer/zoom';

const PICTURE = { width: 2560, height: 1440 };
const ROOM = { width: 1280, height: 800 };

describe('how a picture is seen', () => {
  it('fits all of it, and does not blow up a small one', () => {
    expect(fitOf(PICTURE, ROOM)).toBe(0.5);
    expect(fitOf({ width: 400, height: 1600 }, ROOM)).toBe(0.5);
    expect(fitOf({ width: 200, height: 100 }, ROOM)).toBe(1);
    expect(fitOf(PICTURE, { width: 0, height: 0 }), 'before the window has a size').toBe(1);
  });

  it('stays between all of it and 400%, and never goes past an edge', () => {
    expect(held({ zoom: 0.1, x: 900, y: -900 }, PICTURE, ROOM)).toEqual({ zoom: 0.5, x: 0, y: 0 });
    expect(held({ zoom: 9, x: 0, y: 0 }, PICTURE, ROOM).zoom).toBe(MAX_ZOOM);
    expect(held({ zoom: 1, x: 9000, y: -9000 }, PICTURE, ROOM)).toEqual({
      ...{ zoom: 1, x: 640, y: -320 },
    });
  });

  it('keeps what is under the pointer there', () => {
    const point = { x: 200, y: -100 };
    const before = { zoom: 1, x: 30, y: 10 };
    const after = zoomedAt(before, 2, point, PICTURE, ROOM);
    const under = (view: typeof before) => [
      (point.x - view.x) / view.zoom,
      (point.y - view.y) / view.zoom,
    ];
    expect(under(after)).toEqual(under(before));
  });

  it('goes by stops, from wherever it is', () => {
    expect([stepFrom(0.42, 1), stepFrom(0.42, -1)]).toEqual([0.5, 0.25]);
    expect([stepFrom(1, 1), stepFrom(1, -1)]).toEqual([1.5, 0.75]);
    expect(stepFrom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
  });
});

describe('looking closely', () => {
  const ending: (() => void)[] = [];
  afterEach(() => ending.splice(0).forEach((end) => end()));

  function open(picture = PICTURE) {
    const stage = document.createElement('div');
    const image = document.createElement('img');
    stage.append(image);
    document.body.append(stage);
    Object.defineProperties(stage, {
      clientWidth: { value: ROOM.width },
      clientHeight: { value: ROOM.height },
    });
    stage.getBoundingClientRect = () => new DOMRect(0, 0, ROOM.width, ROOM.height);
    // The fingers of a test are not real ones.
    stage.setPointerCapture = () => undefined;
    const changed = vi.fn();
    const zoom = zoomOn(stage, image, changed);
    ending.push(() => {
      zoom.stop();
      stage.remove();
    });
    zoom.show(picture);
    const key = (name: string, over: KeyboardEventInit = {}) =>
      zoom.key(new KeyboardEvent('keydown', { key: name, cancelable: true, ...over }));
    const at = () => changed.mock.lastCall?.[0] as { zoom: number };
    const pointer = (type: string, id: number, x: number, y: number, kind = 'touch') => {
      const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0 });
      Object.assign(event, { pointerId: id, pointerType: kind });
      stage.dispatchEvent(event);
    };
    return { stage, image, zoom, changed, key, at, pointer };
  }

  it('leaves the presses on what is drawn over it to that', () => {
    const { stage, at, pointer } = open();
    const drawing = document.createElement('div');
    drawing.setAttribute('data-own-pointer', '');
    stage.append(drawing);
    const twice = (on: Element) =>
      on.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));
    twice(drawing);
    expect(at().zoom).toBe(0.5);
    drawing.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(stage.classList.contains('moving')).toBe(false);
    pointer('pointerdown', 1, 10, 10, 'mouse');
    expect(stage.classList.contains('moving')).toBe(true);
    twice(stage);
    expect(at().zoom).toBe(1);
  });

  it('starts with all of it, and follows the keys, with ⌘ and without', () => {
    const { key, changed, at } = open();
    // Where it is, too, for what is drawn over it.
    expect(changed).toHaveBeenLastCalledWith({
      ...{ zoom: 0.5, larger: true, smaller: false },
      ...{ left: 0, top: (ROOM.height - PICTURE.height / 2) / 2, width: PICTURE.width / 2 },
    });
    key('+');
    expect(at().zoom).toBe(0.75);
    key('=', { metaKey: true });
    expect(at().zoom).toBe(1);
    key('-', { ctrlKey: true });
    expect(at().zoom).toBe(0.75);
    key('0', { metaKey: true });
    expect(at().zoom).toBe(0.5);
    for (let i = 0; i < 9; i += 1) key('+');
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: 4, larger: false, smaller: true }),
    );
  });

  it('leaves ← and → for the next picture, and moves with Shift', () => {
    const { key, image } = open();
    key('+');
    key('+');
    const before = image.style.transform;
    expect(key('ArrowRight')).toBe(false);
    expect(key('Escape')).toBe(false);
    expect(image.style.transform).toBe(before);
    expect(key('ArrowRight', { shiftKey: true })).toBe(true);
    expect(image.style.transform).toBe('translate(-1360px, -720px) scale(1)');
    expect(key('ArrowDown')).toBe(true);
    expect(image.style.transform).toBe('translate(-1360px, -800px) scale(1)');
  });

  it('a double click goes to 100% and back, and doubles a small one', () => {
    const large = open();
    const twice = (stage: HTMLElement) => stage.dispatchEvent(new MouseEvent('dblclick'));
    twice(large.stage);
    expect(large.at().zoom).toBe(1);
    twice(large.stage);
    expect(large.at().zoom).toBe(0.5);
    const small = open({ width: 200, height: 100 });
    twice(small.stage);
    expect(small.at().zoom).toBe(2);
  });

  it('two fingers pinch and one moves', () => {
    const { pointer, at, image } = open();
    pointer('pointerdown', 1, 540, 400);
    pointer('pointerdown', 2, 740, 400);
    pointer('pointermove', 2, 940, 400);
    expect(at().zoom).toBe(1);
    pointer('pointerup', 2, 940, 400);
    const before = image.style.transform;
    pointer('pointermove', 1, 500, 380);
    expect(image.style.transform).not.toBe(before);
    pointer('pointerup', 1, 500, 380);
    expect(at().zoom).toBe(1);
  });

  it('two taps are a double one, and a browser that says so as well does not undo it', () => {
    const { pointer, at, stage } = open();
    for (let i = 0; i < 2; i += 1) {
      pointer('pointerdown', 1, 600, 400);
      pointer('pointerup', 1, 602, 401);
    }
    stage.dispatchEvent(new MouseEvent('dblclick'));
    expect(at().zoom).toBe(1);
  });

  it('a wheel moves, and with Ctrl, as a trackpad sends a pinch, it zooms', () => {
    const { stage, at, image } = open();
    const wheel = (init: WheelEventInit) => {
      const event = new WheelEvent('wheel', { cancelable: true, ...init });
      stage.dispatchEvent(event);
      expect(event.defaultPrevented, 'the page does not scroll or grow').toBe(true);
    };
    wheel({ deltaY: -40, ctrlKey: true, clientX: 640, clientY: 400 });
    const { zoom } = at();
    expect(zoom).toBeGreaterThan(0.7);
    const before = image.style.transform;
    wheel({ deltaX: 60, deltaY: 0 });
    expect(at().zoom).toBe(zoom);
    expect(image.style.transform).not.toBe(before);
  });
});
