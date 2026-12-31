import type { FindingPicture, Mark, Recording } from '@/lib/ipc/findings';
import type { PictureInput } from '@/lib/ipc/generated/PictureInput';
import { startHistory, type History } from './marks';

/** The pictures on a card (D-176): their order, which one is shown, and what was removed but not saved yet. Pure. */

/** The same limit as in Rust. */
export const MAX_PICTURES = 6;

export interface CardPicture {
  id: string;
  original: string;
  width: number;
  height: number;
  /** Its own marks, with their own way back. */
  history: History;
  /** The recording it is the first picture of. */
  recording: Recording | null;
}

export interface Pictures {
  list: readonly CardPicture[];
  /** The id of the one that is shown; `null` when there is none. */
  shown: string | null;
  /** The one that was removed last, and can still be brought back. */
  removed: { picture: CardPicture; at: number } | null;
  /** All that were removed here. They are only gone for good when the card is saved. */
  gone: readonly string[];
}

export const NO_PICTURES: Pictures = { list: [], shown: null, removed: null, gone: [] };

const cardPicture = ({ marks, ...one }: FindingPicture): CardPicture => ({
  ...fileOf(one),
  history: startHistory(marks),
});

/** What a recording that comes, is cut or goes changes about a picture. */
const fileOf = ({
  id,
  original,
  width,
  height,
  recording,
}: Omit<FindingPicture, 'marks'>): Omit<CardPicture, 'history'> => ({
  id,
  original,
  width,
  height,
  recording,
});

export const startPictures = (stored: readonly FindingPicture[]): Pictures => ({
  ...NO_PICTURES,
  list: stored.map(cardPicture),
  shown: stored[0]?.id ?? null,
});

export const show = (now: Pictures, id: string): Pictures =>
  now.list.some((one) => one.id === id) ? { ...now, shown: id } : now;

/** Changes the marks of one, or of the one on show. */
export const withMarks = (
  now: Pictures,
  change: (history: History) => History,
  id = now.shown,
): Pictures => ({
  ...now,
  list: now.list.map((one) => (one.id === id ? { ...one, history: change(one.history) } : one)),
});

/** Puts one in another place, from 0. */
export function movedTo(now: Pictures, id: string, to: number): Pictures {
  const picture = now.list.find((one) => one.id === id);
  if (!picture || to < 0 || to >= now.list.length) return now;
  const list = now.list.filter((one) => one !== picture);
  list.splice(to, 0, picture);
  return { ...now, list };
}

/** Removes one. When it was on show, the one that takes its place is. */
export function without(now: Pictures, id: string): Pictures {
  const at = now.list.findIndex((one) => one.id === id);
  const picture = now.list[at];
  if (!picture) return now;
  const list = now.list.filter((one) => one !== picture);
  const next = list[at] ?? list.at(-1);
  return {
    list,
    shown: now.shown === id ? (next?.id ?? null) : now.shown,
    removed: { picture, at },
    gone: [...now.gone, id],
  };
}

export function broughtBack(now: Pictures): Pictures {
  if (!now.removed) return now;
  const { picture, at } = now.removed;
  const list = [...now.list];
  list.splice(at, 0, picture);
  return {
    list,
    shown: picture.id,
    removed: null,
    gone: now.gone.filter((id) => id !== picture.id),
  };
}

/** Takes over what was just stored for the finding, and shows it. One that had to make room cannot be brought back any more. */
export function withStored(now: Pictures, stored: readonly FindingPicture[]): Pictures {
  const known = new Set([...now.list.map((one) => one.id), ...now.gone]);
  const files = new Map(stored.map((one) => [one.id, one]));
  /** One that is here already keeps its marks; its file may be another one. */
  const updated = (one: CardPicture): CardPicture => {
    const file = files.get(one.id);
    return file ? { ...one, ...fileOf(file) } : one;
  };
  const added = stored.filter((one) => !known.has(one.id)).map(cardPicture);
  const list = now.list.map(updated);
  const recorded = list.find(
    ({ recording }, at) => recording && recording.version !== now.list[at]?.recording?.version,
  );
  const { removed } = now;
  return {
    ...now,
    list: [...list, ...added],
    shown: (added.at(-1) ?? recorded)?.id ?? now.shown,
    removed:
      removed && files.has(removed.picture.id)
        ? { ...removed, picture: updated(removed.picture) }
        : null,
  };
}

/** A picture that was taken anew keeps only what was covered: the other marks were about the one before. */
export const coversOnly = (now: Pictures, id: string): Pictures =>
  withMarks(
    now,
    (history) => startHistory(history.now.filter((mark) => mark.kind === 'cover')),
    id,
  );

const inputOf = ({ id, original, history }: CardPicture): PictureInput => ({
  id,
  original,
  marks: history.now,
});

/** What a save stores: what is on the card. */
export const picturesToSave = (now: Pictures): PictureInput[] => now.list.map(inputOf);

/** What a draft keeps while the person goes on: also the one that can still be brought back. */
export const picturesToKeep = (now: Pictures): PictureInput[] =>
  (now.removed ? broughtBack(now).list : now.list).map(inputOf);

/** The picture that has the recording; a finding has one at most. */
export const recordedOf = (list: readonly CardPicture[]) =>
  list.find((one) => one.recording !== null) ?? null;

export const hasCover = (marks: readonly Mark[]) => marks.some((mark) => mark.kind === 'cover');
