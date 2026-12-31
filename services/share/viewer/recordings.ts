// The recordings of a list of findings (22J): each is an MP4 in pieces, and a piece is an encrypted file like a picture.
// They are fetched only when somebody plays one, a few at a time, checked, and kept as a `blob:` address.

import type { SharedVideo } from './findings';
import { LinkError } from './link';
import type { LoadRecording } from './player';

/** How many pieces are on their way at once. */
const AT_ONCE = 3;
/** How long to wait before a piece is asked for again. There is one more try than there are waits. */
const WAITS_MS = [500, 2000];

/** An MP4 names itself in its first box, after the length of it. */
const isMp4 = (bytes: Uint8Array | undefined) =>
  bytes !== undefined && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Recordings {
  /** One that failed goes on with the pieces that are missing the next time. */
  load: LoadRecording;
  /** Lets go of every recording that has a piece not in `files` any more. */
  keep: (files: ReadonlySet<string>) => void;
}

/** One recording: what is there of it, and its address once it is whole. */
interface Known {
  files: readonly string[];
  pieces: Map<string, Uint8Array<ArrayBuffer>>;
  address: Promise<string> | null;
}

export function recordingStore(
  fetchPiece: (file: string) => Promise<Uint8Array<ArrayBuffer>>,
): Recordings {
  const known = new Map<string, Known>();

  /** A piece, asked for again when the connection fails. A link that ended is not asked again. */
  const piece = async (file: string): Promise<Uint8Array<ArrayBuffer>> => {
    for (const ms of WAITS_MS) {
      try {
        return await fetchPiece(file);
      } catch (failure) {
        if (failure instanceof LinkError && failure.trouble === 'gone') throw failure;
        await wait(ms);
      }
    }
    return fetchPiece(file);
  };

  const whole = async (
    { parts, bytes }: SharedVideo,
    { pieces }: Known,
    progress: (part: number) => void,
  ): Promise<string> => {
    const size = () => [...pieces.values()].reduce((sum, one) => sum + one.length, 0);
    const missing = parts.filter((file) => !pieces.has(file));
    let failed = false;
    const fetchNext = async (): Promise<void> => {
      for (let file = missing.shift(); file !== undefined && !failed; file = missing.shift()) {
        try {
          pieces.set(file, await piece(file));
        } catch (failure) {
          failed = true;
          throw failure;
        }
        progress(Math.min(1, size() / bytes));
      }
    };
    progress(Math.min(1, size() / bytes));
    // All of them settle first, so what is still on its way is kept too and not asked for twice.
    const ends = await Promise.allSettled(Array.from({ length: AT_ONCE }, fetchNext));
    for (const end of ends) if (end.status === 'rejected') throw end.reason;

    const ordered = parts.flatMap((file) => pieces.get(file) ?? []);
    const right = size() === bytes && isMp4(ordered[0]);
    // The address has them from here on. Wrong ones are of no use to the next try either.
    pieces.clear();
    if (!right) throw new Error('not the recording');
    return URL.createObjectURL(new Blob(ordered, { type: 'video/mp4' }));
  };

  return {
    load(video, progress) {
      const name = video.parts.join(' ');
      const one = known.get(name) ?? { files: video.parts, pieces: new Map(), address: null };
      known.set(name, one);
      if (one.address) return one.address;
      const address = whole(video, one, progress);
      one.address = address;
      address.catch(() => (one.address = null));
      return address;
    },
    keep(files) {
      for (const [name, one] of known) {
        if (one.files.every((file) => files.has(file))) continue;
        known.delete(name);
        void one.address?.then(
          (url) => URL.revokeObjectURL(url),
          () => undefined,
        );
      }
    },
  };
}
