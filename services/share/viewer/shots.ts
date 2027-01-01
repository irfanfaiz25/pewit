// The pictures of a finding on its card (D-176): one large, and when there are more, all of them small under it in their
// order. On paper every one of them is there.

import { node, whenNear } from './dom';
import type { FindingStrings, SharedPicture } from './findings';
import { playerOf, PLAY_SIGN, type PlayOptions } from './player';

/** What a card shows of its pictures. `show` fetches all of them now, and settles when each is there or could not be opened. */
export interface Shot {
  figure: HTMLElement;
  show: () => Promise<void>;
}

/** From this ratio of height to width on a picture gets more height, as in the app (`features/findings/shape.ts`). */
const TALL = 1.2;

interface ShotOptions {
  t: FindingStrings;
  /** The address of a picture, by the name in the list. */
  load: (file: string) => Promise<string>;
  /** Opens a picture of these to look at it closely (`lightbox.ts`); not in Pewit's preview. */
  zoom?: ZoomIn;
  /** Plays the recording a picture is the first frame of. Without it a card only says that there is one. */
  play?: PlayOptions;
}

/** The pictures with their names, the one to begin with, and what to do when it is closed at one of them. */
export interface ZoomIn {
  label: string;
  labelOf: (picture: string) => string;
  open: (
    pictures: { load: () => Promise<string>; name: string }[],
    at: number,
    closed: (at: number) => void,
  ) => void;
}

/** The pictures of a finding with this title, or null when it has none. */
export function shotOf(
  title: string,
  pictures: readonly SharedPicture[],
  options: ShotOptions,
): Shot | null {
  const [only, second] = pictures;
  if (!only) return null;
  if (second) return stepsShot(title, pictures, options);
  const name = options.t.picture(title);
  const shot = pictureShot(only, { name, title }, options, {
    look: () =>
      options.zoom?.open([{ load: () => options.load(only.file), name }], 0, () => shot.focus()),
  });
  return shot;
}

/** One picture on the page, and its button for a closer look, which gets the focus back. */
interface PictureShot extends Shot {
  focus: () => void;
  /** Stops its recording. */
  rest: () => void;
}

function stepsShot(title: string, pictures: readonly SharedPicture[], options: ShotOptions): Shot {
  const { t } = options;
  const count = pictures.length;
  const figure = node('div', 'steps');
  const strip = node('ul', 'strip');
  strip.setAttribute('aria-label', t.pictures);
  const place = node('span');
  // Said after a click on either side, where the focus does not move to the picture.
  place.setAttribute('aria-live', 'polite');
  let now = 0;

  const steps = pictures.map((picture, at) => {
    const name = `${t.pictureAt(at + 1, count)}, ${title}`;
    const small = node('button');
    small.type = 'button';
    const recorded = picture.video !== undefined;
    const label = t.pictureAt(at + 1, count);
    small.setAttribute('aria-label', recorded ? `${label}, ${t.recording}` : label);
    small.append(node('span', undefined, recorded ? `${at + 1} ${PLAY_SIGN}` : String(at + 1)));
    small.addEventListener('click', () => {
      choose(at);
      // Safari does not focus what is clicked, and the arrow keys go on from here.
      small.focus();
    });
    small.addEventListener('keydown', (event) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (by === undefined || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      choose(at + by);
      steps[now]?.small.focus();
    });
    const line = node('li');
    line.append(small);
    strip.append(line);
    const shot = pictureShot(picture, { name, title }, options, {
      ready: (address) => {
        const image = node('img');
        image.alt = '';
        image.src = address;
        small.querySelector('img')?.remove();
        small.prepend(image);
      },
      look: () => look(at),
    });
    const step = node('div', 'step');
    // Said on paper, where all of them are.
    step.append(shot.figure, node('p', 'at', t.at(at + 1, count)));
    return { step, small, shot };
  });

  /** Shows another one; after the last comes the first. */
  function choose(at: number): void {
    now = (at + count) % count;
    steps.forEach(({ step, small, shot }, index) => {
      step.classList.toggle('now', index === now);
      if (index !== now) shot.rest();
      if (index === now) small.setAttribute('aria-current', 'true');
      else small.removeAttribute('aria-current');
    });
    place.textContent = t.at(now + 1, count);
  }
  /** A closer look at all of them. The card then shows the one that was looked at last. */
  const look = (at: number) =>
    options.zoom?.open(
      pictures.map(({ file }, index) => ({
        load: () => options.load(file),
        name: t.pictureAt(index + 1, count),
      })),
      at,
      (last) => {
        choose(last);
        steps[now]?.shot.focus();
      },
    );
  const beside = (sign: string, name: string, by: number) => {
    const button = node('button', undefined, sign);
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.addEventListener('click', () => choose(now + by));
    return button;
  };
  const turn = node('p', 'turn');
  turn.append(beside('‹', t.previous, -1), place, beside('›', t.next, 1));
  choose(0);
  figure.append(...steps.map(({ step }) => step), turn, strip);

  // The large one first, then the small ones in their order.
  const show = async () => {
    await Promise.all(steps.map(({ shot }) => shot.show()));
  };
  whenNear(figure, () => void show());
  return { figure, show };
}

/** One picture. `name` says what it is of, `title` is the finding's, `ready` hears its address once it is there, and `look` opens it closely. */
function pictureShot(
  picture: SharedPicture,
  { name, title }: { name: string; title: string },
  { t, load, zoom, play }: ShotOptions,
  { ready, look }: { ready?: (address: string) => void; look: () => void },
): PictureShot {
  const figure = node('figure', picture.height >= picture.width * TALL ? 'shot tall' : 'shot');
  const image = node('img');
  image.alt = name;
  image.width = picture.width;
  image.height = picture.height;
  const later = node('p', 'later', t.pictureLater);
  // A click anywhere on the picture does the same as its button, which the keyboard and a screen reader find.
  const closer = node('button', 'look', zoom?.label);
  closer.type = 'button';
  if (zoom) {
    closer.setAttribute('aria-label', zoom.labelOf(name));
    figure.classList.add('can-zoom');
    for (const part of [image, closer]) part.addEventListener('click', look);
  }
  // As large as the picture, also before that is there. A recording is played in it, with the words about it under it.
  const frame = node('div', 'frame');
  // An image without an address has no size of its own, so its room is made from these and nothing jumps.
  frame.style.setProperty('--wide', `${picture.width}px`);
  frame.style.setProperty('--ratio', String(picture.width / picture.height));
  // Until it can be seen, a quiet place with a turning ring; never the browser's sign for a broken picture.
  const wait = (on: boolean) => figure.setAttribute('aria-busy', String(on));
  const player = picture.video && playerOf(title, picture.video, { figure, frame }, { t, play });
  /** What plays the recording, also while it does: that goes on whatever becomes of the picture. */
  const playing = () =>
    [player?.button, frame.querySelector('video')].filter((part) => part instanceof HTMLElement);
  const parts = [image, ...(zoom ? [closer] : []), later];
  let shown: Promise<void> | null = null;

  const fail = () => {
    shown = null;
    wait(false);
    figure.classList.remove('ready');
    const again = node('button', 'again', t.pictureAgain);
    again.type = 'button';
    again.addEventListener('click', () => void show());
    // The recording may still play.
    frame.replaceChildren(node('p', 'gone', t.pictureGone), again, ...playing());
  };
  const show = (): Promise<void> => {
    shown ??= (async () => {
      wait(true);
      frame.replaceChildren(...parts, ...playing());
      try {
        const address = await load(picture.file);
        image.src = address;
        ready?.(address);
        // So that it is on the paper too; a browser that cannot say so has the `error` event.
        await image.decode?.();
        figure.classList.add('ready');
        wait(false);
      } catch {
        fail();
      }
    })();
    return shown;
  };
  image.addEventListener('error', fail);
  frame.append(...parts, ...playing());
  figure.append(frame, ...(player ? [player.about] : []));
  wait(true);
  whenNear(figure, () => void show());
  return {
    figure,
    show,
    focus: () => closer.focus({ preventScroll: true }),
    rest: () => player?.rest(),
  };
}
