// Looking closely at a picture (22C, D-203): how large it is, where it stands, and what the pointer, the trackpad, fingers
// and keys do with it. The developer's page (`lightbox.ts`) and Pewit's own viewer both use this. Sizes are in CSS pixels,
// and at 100% every pixel of the picture is one of them.

export const MAX_ZOOM = 4;
/** Where + and - stop on their way. */
const STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, MAX_ZOOM];
/** How far an arrow key moves the picture. */
const NUDGE = 80;
/** A second tap within this time and distance is a double one; a finger that moved less than that did not drag. */
const TAP_MS = 350;
const TAP_NEAR = 30;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** How a picture is seen. `x` and `y` say how far its middle is from the middle of the room. */
export interface View extends Point {
  zoom: number;
}

/** The zoom at which all of it is seen. One that is smaller than its room is not blown up. */
export function fitOf(picture: Size, room: Size): number {
  if (!picture.width || !picture.height || !room.width || !room.height) return 1;
  return Math.min(1, room.width / picture.width, room.height / picture.height);
}

const between = (value: number, least: number, most: number) =>
  Math.min(Math.max(value, least), most);

/** The view that is allowed: not smaller than all of it, not larger than 400%, and never past its edge. */
export function held(view: View, picture: Size, room: Size): View {
  const zoom = between(view.zoom, fitOf(picture, room), MAX_ZOOM);
  const along = (at: number, side: number, space: number) => {
    const past = Math.max(0, (side * zoom - space) / 2);
    // Adding 0 makes a -0 one too.
    return between(at, -past, past) + 0;
  };
  return {
    zoom,
    x: along(view.x, picture.width, room.width),
    y: along(view.y, picture.height, room.height),
  };
}

/** Another zoom, with what is under `point` (from the middle of the room) staying there. */
export function zoomedAt(view: View, zoom: number, point: Point, picture: Size, room: Size): View {
  const next = between(zoom, fitOf(picture, room), MAX_ZOOM);
  const by = next / view.zoom;
  return held(
    { zoom: next, x: point.x - (point.x - view.x) * by, y: point.y - (point.y - view.y) * by },
    picture,
    room,
  );
}

/** The next stop of + (`1`) or - (`-1`), from where it is. */
export function stepFrom(zoom: number, way: 1 | -1): number {
  const past = (stop: number) => (way === 1 ? stop > zoom * 1.001 : stop < zoom * 0.999);
  const stops = STEPS.filter(past);
  return (way === 1 ? stops[0] : stops.at(-1)) ?? zoom;
}

export interface Zoom {
  /** Another picture, of this size. It starts with all of it in view. */
  show: (picture: Size) => void;
  fit: () => void;
  /** One stop larger or smaller, from the middle. */
  step: (way: 1 | -1) => void;
  /** What a key does here. False when it is not one of these, so that it can mean something else. */
  key: (event: KeyboardEvent) => boolean;
  stop: () => void;
}

/** Where the picture is, and whether + and - can do something. */
export interface Room {
  zoom: number;
  /** Its left and top edge from those of the stage, and how wide it is there. */
  left: number;
  top: number;
  width: number;
  larger: boolean;
  smaller: boolean;
}

/** WebKit's own event for two fingers on a trackpad; the others send a wheel with Ctrl. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

/**
 * Lets `image` be looked at inside `stage`. The style sheet puts the image's top left corner in the middle of the stage;
 * everything from there is done here. `changed` hears of every new view. What has `data-own-pointer` keeps the presses on
 * it, so it can be drawn on.
 */
export function zoomOn(
  stage: HTMLElement,
  image: HTMLElement,
  changed: (room: Room) => void,
): Zoom {
  const ending = new AbortController();
  let picture: Size = { width: 0, height: 0 };
  let view: View = { zoom: 1, x: 0, y: 0 };
  /** All of it is in view, and stays so when the window changes. */
  let fitted = true;
  const room = (): Size => ({ width: stage.clientWidth, height: stage.clientHeight });

  const set = (next: View) => {
    const fit = fitOf(picture, room());
    view = held(next, picture, room());
    fitted = view.zoom <= fit * 1.001;
    // Whole pixels, so that text at 100% is not blurred.
    const left = Math.round(view.x - (picture.width * view.zoom) / 2);
    const top = Math.round(view.y - (picture.height * view.zoom) / 2);
    image.style.transform = `translate(${left}px, ${top}px) scale(${view.zoom})`;
    stage.classList.toggle(
      'can-move',
      picture.width * view.zoom > room().width + 1 ||
        picture.height * view.zoom > room().height + 1,
    );
    changed({
      zoom: view.zoom,
      left: room().width / 2 + left,
      top: room().height / 2 + top,
      width: picture.width * view.zoom,
      larger: view.zoom < MAX_ZOOM,
      smaller: !fitted,
    });
  };
  const fit = () => set({ zoom: fitOf(picture, room()), x: 0, y: 0 });
  const to = (zoom: number, point: Point = { x: 0, y: 0 }) =>
    set(zoomedAt(view, zoom, point, picture, room()));
  const move = (x: number, y: number) => set({ ...view, x: view.x + x, y: view.y + y });
  const step = (way: 1 | -1) => to(stepFrom(view.zoom, way));

  const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const box = stage.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  };
  /** All of it, or as large as it is; one that is no larger than its room is doubled. */
  const twice = (point: Point) => {
    if (!fitted) fit();
    else to(view.zoom > 0.95 ? 2 : 1, point);
  };

  const on = <K extends keyof HTMLElementEventMap>(
    name: K,
    run: (event: HTMLElementEventMap[K]) => void,
  ) => stage.addEventListener(name, run, { signal: ending.signal, passive: false });

  const elsewhere = ({ target }: Event) =>
    target instanceof Element && target.closest('[data-own-pointer]') !== null;

  // A mouse drags; one finger drags and two pinch.
  const down = new Map<number, Point>();
  /** The last tap of a finger, and whether the present one is still a tap. */
  let tapped: (Point & { at: number }) | null = null;
  let still = false;
  let touch = false;

  on('pointerdown', (event) => {
    if (elsewhere(event)) return;
    touch = event.pointerType === 'touch';
    if (event.button !== 0 || down.size === 2) return;
    down.set(event.pointerId, pointOf(event));
    still = down.size === 1;
    stage.setPointerCapture?.(event.pointerId);
    stage.classList.add('moving');
  });
  on('pointermove', (event) => {
    const before = down.get(event.pointerId);
    if (!before) return;
    const now = pointOf(event);
    const other = [...down].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) {
      // A finger is never quite still.
      if (touch && still && Math.hypot(now.x - before.x, now.y - before.y) < 8) return;
      still = false;
      move(now.x - before.x, now.y - before.y);
    } else {
      const apart = (point: Point) => Math.max(1, Math.hypot(point.x - other.x, point.y - other.y));
      const middle = (point: Point) => ({
        x: (point.x + other.x) / 2,
        y: (point.y + other.y) / 2,
      });
      const [from, at] = [middle(before), middle(now)];
      const moved = { ...view, x: view.x + at.x - from.x, y: view.y + at.y - from.y };
      set(zoomedAt(moved, view.zoom * (apart(now) / apart(before)), at, picture, room()));
    }
    down.set(event.pointerId, now);
  });
  const lift = (event: PointerEvent) => {
    if (!down.delete(event.pointerId)) return;
    if (down.size === 0) stage.classList.remove('moving');
    if (!touch || !still || event.type !== 'pointerup') return;
    const now = pointOf(event);
    const again =
      tapped !== null &&
      event.timeStamp - tapped.at < TAP_MS &&
      Math.hypot(now.x - tapped.x, now.y - tapped.y) < TAP_NEAR;
    tapped = again ? null : { ...now, at: event.timeStamp };
    if (again) twice(now);
  };
  on('pointerup', lift);
  on('pointercancel', lift);
  on('dblclick', (event) => {
    // Some browsers send this for two taps as well, which are counted above.
    if (!touch && !elsewhere(event)) twice(pointOf(event));
  });

  on('wheel', (event) => {
    event.preventDefault();
    const line = event.deltaMode === 1 ? 16 : 1;
    if (event.ctrlKey || event.metaKey)
      // A mouse wheel turns in large steps, fingers in small ones.
      to(view.zoom * Math.exp(-between(event.deltaY * line, -40, 40) / 100), pointOf(event));
    else move(-event.deltaX * line, -event.deltaY * line);
  });

  let from = 1;
  const gesture = (name: string, run: (event: GestureEvent) => void) =>
    stage.addEventListener(
      name,
      (event) => {
        // The page itself is not to be made larger. On a phone the fingers are pointers already.
        event.preventDefault();
        if (down.size === 0) run(event as GestureEvent);
      },
      { signal: ending.signal, passive: false },
    );
  gesture('gesturestart', () => (from = view.zoom));
  gesture('gesturechange', (event) => to(from * event.scale, pointOf(event)));

  const watcher =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => (fitted ? fit() : set(view)));
  watcher?.observe(stage);

  const ARROWS: Record<string, [number, number]> = {
    ArrowUp: [0, NUDGE],
    ArrowDown: [0, -NUDGE],
    ArrowLeft: [NUDGE, 0],
    ArrowRight: [-NUDGE, 0],
  };
  return {
    show(next) {
      picture = next;
      fit();
    },
    fit,
    step,
    key(event) {
      if (event.altKey) return false;
      if (event.key === '+' || event.key === '=') step(1);
      else if (event.key === '-' || event.key === '_') step(-1);
      else if (event.key === '0') fit();
      else {
        const by = ARROWS[event.key];
        const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
        // Without Shift these two go to another picture.
        if (!by || event.metaKey || event.ctrlKey || (sideways && !event.shiftKey)) return false;
        move(...by);
      }
      event.preventDefault();
      return true;
    },
    stop() {
      ending.abort();
      watcher?.disconnect();
    },
  };
}
