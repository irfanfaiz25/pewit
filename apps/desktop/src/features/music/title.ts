/** How a title is set: its size in px, on how many lines, and whether its ending has a line of its own. */
export interface TitleFit {
  size: number;
  lines: 1 | 2;
  split: boolean;
}

export interface TitleParts {
  main: string;
  /** What a player adds behind the name of the song: "Remastered 2011", "(feat. …)", "Live". Empty when there is none. */
  ending: string;
}

/** Endings that say which version of the song it is. Anything else behind a dash may be the song itself. */
const VERSION =
  /\b(remaster(ed)?|live|feat|ft|featuring|version|versi|edit|mix|remix|acoustic|akustik|demo|mono|stereo|deluxe|bonus|instrumental|karaoke|unplugged|session|soundtrack|from|ost)\b/i;
const BRACKETS = /(?:\s+[([][^()[\]]+[)\]]|\s*[（【][^（）【】]+[）】])$/;
const DASH = /\s[-–—]\s+([^-–—]+)$/;
const GUEST = /\s(?:feat|ft)\.?\s\S.*$/i;

/** Takes the endings off a title, from the last one on, so "Song (feat. A) - Live" is "Song" and "(feat. A) - Live". */
export function titleParts(title: string): TitleParts {
  const whole = title.trim();
  let main = whole;
  for (;;) {
    const dash = DASH.exec(main);
    const found =
      BRACKETS.exec(main) ??
      (dash && VERSION.test(dash[1] ?? '') ? dash : null) ??
      GUEST.exec(main);
    if (!found || !main.slice(0, found.index).trim()) break;
    main = main.slice(0, found.index).trim();
  }
  return {
    main,
    ending: whole
      .slice(main.length)
      .trim()
      .replace(/^[-–—]\s+/, ''),
  };
}

/** Whether a text fits the width at a size, on one line or broken between words on at most two. */
export type Fits = (text: string, size: number, lines: 1 | 2) => boolean;

/**
 * The best way to set a title, `sizes` from large to small. It is one large line when that fits. Otherwise the ending goes
 * to a line of its own, or the words break over two lines, each at the largest size that fits. What fits nowhere is one
 * line at the smallest size, which glides (`GlideLine`).
 */
export function fitTitle(
  title: string,
  sizes: readonly [number, ...number[]],
  maxLines: 1 | 2,
  fits: Fits,
): TitleFit {
  const large = sizes[0];
  if (maxLines === 1 || fits(title, large, 1)) return { size: large, lines: 1, split: false };
  const { main, ending } = titleParts(title);
  const smallest = sizes[sizes.length - 1] ?? large;
  if (ending) {
    return { size: sizes.find((size) => fits(main, size, 1)) ?? smallest, lines: 1, split: true };
  }
  const size = sizes.slice(1).find((each) => fits(title, each, 2));
  return size === undefined
    ? { size: smallest, lines: 1, split: false }
    : { size, lines: 2, split: false };
}

/** Measures in the page itself, with the title's own letters. The element is gone again before anything is drawn. */
export function measureIn(box: HTMLElement): { fits: Fits; done: () => void } {
  const ghost = document.createElement('span');
  ghost.className = 'music-title-ghost';
  box.append(ghost);
  const room = box.clientWidth;
  return {
    fits: (text, size, lines) => {
      ghost.textContent = text;
      ghost.style.fontSize = `${size}px`;
      ghost.dataset['lines'] = String(lines);
      if (lines === 1) return ghost.offsetWidth <= room;
      return ghost.scrollWidth <= room && ghost.offsetHeight < size * 1.12 * 2.6;
    },
    done: () => ghost.remove(),
  };
}

/** A gliding line moves this fast, and stands still at both ends for the rest of the time (`music-glide`). */
const PX_PER_SECOND = 60;
const MOVING_SHARE = 0.38;
export const glideMs = (px: number, longest = Infinity) =>
  Math.min(longest, Math.round((Math.max(px, 40) / PX_PER_SECOND / MOVING_SHARE) * 1000));
