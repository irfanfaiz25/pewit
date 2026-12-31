// A picture of a finding over the whole page, to look at closely (22C, D-203). It is the same copy as on the card, with
// its marks and covers. Back closes it, as Esc does: a phone has no other key for that.

import type { BoardStrings } from './board-strings';
import { node } from './dom';
import { zoomOn } from './zoom';

export interface Looking {
  /** What it is about: the number and title of the finding. */
  title: string;
  /** Each picture: its address, once it is there, and its name. */
  pictures: readonly { load: () => Promise<string>; name: string }[];
  /** The one to begin with, from 0. */
  at: number;
  /** It was closed at this one. The focus is the caller's to give back. */
  closed: (at: number) => void;
}

/** Of the entry in the browser's history that Back leaves. The address stays as it is: it holds the key. */
const isOurs = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'zoom' in state;

/** Opens a picture over the page. */
export function lookAt(looking: Looking, t: BoardStrings['zoom']): void {
  const { pictures } = looking;
  const count = pictures.length;
  let now = -1;

  const dialog = node('dialog', 'zoom');
  dialog.setAttribute('aria-label', looking.title);
  const title = node('p', 'title', looking.title);
  const place = node('p', 'place');
  place.setAttribute('role', 'status');
  const stage = node('div', 'stage');
  const image = node('img');
  image.draggable = false;
  const gone = node('p', 'gone', t.gone);
  stage.append(image, gone);

  const button = (sign: string, name: string, run: () => void) => {
    const made = node('button', undefined, sign);
    made.type = 'button';
    made.title = name;
    made.setAttribute('aria-label', name);
    made.addEventListener('click', run);
    return made;
  };
  const say = (zoom: number) => {
    const size = `${Math.round(zoom * 100)}%`;
    place.textContent = count > 1 ? `${pictures[now]?.name ?? ''}, ${size}` : size;
  };

  const zoom = zoomOn(stage, image, (room) => {
    say(room.zoom);
    // Not `disabled`: the focus would be lost at the last stop.
    larger.setAttribute('aria-disabled', String(!room.larger));
    smaller.setAttribute('aria-disabled', String(!room.smaller));
  });
  const larger = button('+', t.larger, () => zoom.step(1));
  const smaller = button('−', t.smaller, () => zoom.step(-1));
  const tools = node('div', 'tools');
  if (count > 1)
    tools.append(
      button('‹', t.previous, () => turn(-1)),
      button('›', t.next, () => turn(1)),
    );
  const close = button('✕', t.close, () => dialog.close());
  tools.append(
    smaller,
    larger,
    button(t.fit, t.fitAll, () => zoom.fit()),
    close,
  );
  const bar = node('div', 'bar');
  const words = node('div', 'words');
  words.append(title, place);
  bar.append(words, tools);
  dialog.append(bar, stage);

  function turn(by: number): void {
    void show((now + by + count) % count);
  }

  async function show(at: number): Promise<void> {
    const picture = pictures[at];
    if (!picture || at === now) return;
    now = at;
    stage.classList.remove('ready', 'failed');
    say(1);
    try {
      const address = await picture.load();
      if (now !== at) return;
      image.src = address;
      image.alt = picture.name;
      await image.decode();
      if (now !== at) return;
      zoom.show({ width: image.naturalWidth, height: image.naturalHeight });
      stage.classList.add('ready');
    } catch {
      if (now === at) stage.classList.add('failed');
    }
  }

  dialog.addEventListener('keydown', (event) => {
    if (zoom.key(event)) return;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by === undefined || count < 2 || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    turn(by);
  });
  const back = () => dialog.close();
  dialog.addEventListener('close', () => {
    window.removeEventListener('popstate', back);
    zoom.stop();
    dialog.remove();
    // Closed here and not with Back: its entry goes too.
    if (isOurs(history.state)) history.back();
    looking.closed(now);
  });

  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  // One that a reload left there is used again.
  if (!isOurs(history.state)) history.pushState({ zoom: true }, '');
  window.addEventListener('popstate', back);
  void show(looking.at);
}
