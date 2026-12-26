// The pictures of a list of findings: fetched and decrypted a few at a time, checked, and kept as `blob:` addresses, which
// is all the page's policy lets an image have beside its own origin.

/** How many are on their way at once: a list can hold 200. */
const AT_ONCE = 4;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (bytes: Uint8Array, magic: number[]) =>
  magic.every((byte, index) => bytes[index] === byte);

/** What the bytes are, by how they start. Null for anything Pewit does not send, such as an SVG. */
export function imageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (startsWith(bytes, PNG)) return 'image/png';
  return startsWith(bytes, JPEG) ? 'image/jpeg' : null;
}

export interface Pictures {
  /** The address of a picture. One that failed is fetched again the next time. */
  load: (file: string) => Promise<string>;
  /** Lets go of every picture that is not in `files` any more. */
  keep: (files: ReadonlySet<string>) => void;
}

export function pictureStore(
  fetchPicture: (file: string) => Promise<Uint8Array<ArrayBuffer>>,
): Pictures {
  const known = new Map<string, Promise<string>>();
  const waiting: (() => void)[] = [];
  let busy = 0;

  const turn = async (): Promise<void> => {
    if (busy >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    else busy += 1;
  };
  // A turn that ends is handed to the next in line, so `busy` stays as it is then.
  const done = (): void => {
    const next = waiting.shift();
    if (next) next();
    else busy -= 1;
  };
  const get = async (file: string): Promise<string> => {
    await turn();
    try {
      const bytes = await fetchPicture(file);
      const type = imageType(bytes);
      if (type === null) throw new Error('not a picture');
      return URL.createObjectURL(new Blob([bytes], { type }));
    } finally {
      done();
    }
  };

  return {
    load(file) {
      const before = known.get(file);
      if (before) return before;
      const address = get(file);
      known.set(file, address);
      address.catch(() => known.delete(file));
      return address;
    },
    keep(files) {
      for (const [file, address] of known) {
        if (files.has(file)) continue;
        known.delete(file);
        void address.then(
          (url) => URL.revokeObjectURL(url),
          () => undefined,
        );
      }
    },
  };
}
