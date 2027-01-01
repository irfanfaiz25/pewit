// The recording of a finding on its card (22J). The picture is its first frame; a button on it fetches the recording and
// plays it in the same place. On paper the picture stays, with the words under it.

import { node } from './dom';
import { fileName } from './download';
import type { FindingStrings, SharedVideo } from './findings';

/** Gives the address of a recording. `progress` hears how much of it is there, from 0 to 1. */
export type LoadRecording = (
  video: SharedVideo,
  progress: (part: number) => void,
) => Promise<string>;

/** How a recording is played. Without it a card only says that there is one. */
export interface PlayOptions {
  load: LoadRecording;
  /** Whether it can be saved as a file: on the page, not in Pewit's preview. */
  download?: boolean;
}

export interface Player {
  /** On the picture. Null when recordings are not played here. */
  button: HTMLButtonElement | null;
  /** Under it: what it is, how the loading goes, and what can be done. */
  about: HTMLElement;
  /** Stops it, also one that is still being fetched: another picture is looked at. */
  rest: () => void;
}

// As text: without the second character some systems draw a coloured picture.
export const PLAY_SIGN = '▶\ufe0e';

/** "0:12". */
export function lengthOf(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "2.5", in megabytes as Finder counts them. Never "0.0". */
export const megabytes = (bytes: number): string => Math.max(0.1, bytes / 1e6).toFixed(1);

/** The player of `video`. `frame` holds the picture, `figure` all of it: it is `playing` while the video is in its place. */
export function playerOf(
  title: string,
  video: SharedVideo,
  { figure, frame }: { figure: HTMLElement; frame: HTMLElement },
  { t, play: options }: { t: FindingStrings; play?: PlayOptions | undefined },
): Player {
  const about = node('div', 'recording');
  about.append(node('p', 'length', t.recordingAbout(lengthOf(video.ms), megabytes(video.bytes))));
  if (!options) return { button: null, about, rest: () => undefined };

  const button = node('button', 'play', PLAY_SIGN);
  button.type = 'button';
  button.setAttribute('aria-label', t.playOf(title));
  const status = node('p', 'status');
  status.setAttribute('role', 'status');
  const next = node('div', 'next');
  about.append(status, next);

  let busy = false;
  /** Whether it starts by itself once it is there. */
  let wanted = false;
  let screen: HTMLVideoElement | null = null;

  const save = (address: string) => {
    const link = node('a', 'save', t.download);
    link.href = address;
    link.download = fileName(title, 'mp4');
    link.setAttribute('aria-label', t.downloadOf(title));
    return link;
  };
  const again = () => {
    const made = node('button', 'again', t.pictureAgain);
    made.type = 'button';
    made.addEventListener('click', () => {
      // It goes away; the one on the picture does the same.
      button.focus({ preventScroll: true });
      void start();
    });
    return made;
  };

  const show = (address: string) => {
    const made = node('video');
    /** It cannot be played here: the picture comes back, and the file can be opened with something else. */
    const refuse = () => {
      const held = document.activeElement === made;
      screen = null;
      made.remove();
      figure.classList.remove('playing');
      status.textContent = t.cannotPlay;
      const link = options.download ? save(address) : null;
      next.replaceChildren(...(link ? [link] : []));
      if (held) (link ?? button).focus({ preventScroll: true });
    };
    if (made.canPlayType('video/mp4') === '') {
      refuse();
      return;
    }
    made.controls = true;
    // The attributes, not only the properties: phones look at these before they play in the page.
    for (const name of ['muted', 'playsinline']) made.setAttribute(name, '');
    made.muted = true;
    made.tabIndex = 0;
    made.setAttribute('aria-label', t.recordingOf(title));
    made.addEventListener('error', refuse);
    // Its first frame is the picture: that stays until the video has one to show.
    const still = frame.querySelector('img')?.src;
    if (still) made.poster = still;
    made.src = address;
    const held = figure.contains(document.activeElement);
    screen = made;
    frame.append(made);
    figure.classList.add('playing');
    status.textContent = '';
    next.replaceChildren(...(options.download ? [save(address)] : []));
    if (held) made.focus({ preventScroll: true });
    // A browser that does not start it by itself shows the controls, and one that cannot play it has `error`.
    if (wanted) made.play().catch(() => undefined);
  };

  const progress = (part: number) => {
    const done = `${Math.floor(part * 100)}%`;
    button.textContent = done;
    status.textContent = t.loading(done);
  };
  async function start(): Promise<void> {
    wanted = true;
    if (busy || !options) return;
    busy = true;
    // Not `disabled`: the focus would be lost.
    button.setAttribute('aria-disabled', 'true');
    next.replaceChildren();
    try {
      progress(0);
      show(await options.load(video, progress));
    } catch {
      status.textContent = t.recordingGone;
      next.replaceChildren(again());
    } finally {
      busy = false;
      button.removeAttribute('aria-disabled');
      button.textContent = PLAY_SIGN;
    }
  }
  button.addEventListener('click', () => void start());

  return {
    button,
    about,
    rest() {
      wanted = false;
      screen?.pause();
    },
  };
}
