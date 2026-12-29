import { KEY_LENGTH, MAX_PLAINTEXT, NONCE_LENGTH, TAG_LENGTH, VERSION } from '../format.mjs';

/** The smallest valid blob: version, nonce and a tag around an empty text. */
export const MIN_BLOB = 1 + NONCE_LENGTH + TAG_LENGTH;
/** The largest valid blob: a full 1 MiB text. */
export const MAX_BLOB = MIN_BLOB + MAX_PLAINTEXT;
/** The only wire format version the server stores. It reads the version byte and nothing else of the blob. */
export const BLOB_VERSION = VERSION;

/** The expiries a share can have, in days (D-078). */
export const EXPIRY_DAYS = [1, 7, 30] as const;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** An id is 16 random bytes and a delete token 32, both base64url without padding. */
export const ID_BYTES = 16;
export const TOKEN_BYTES = KEY_LENGTH;

/** The pictures of one link (D-157). */
export const MAX_FILES = 200;
/** The answers of one link; a list has at most as many findings. */
export const MAX_MARKS = 500;
/**
 * An encrypted answer: 400 characters of text and two names, whatever the script (D-185). It is kept in an object's metadata,
 * where R2 allows 8 KiB.
 */
export const MAX_ANSWER_BLOB = 2560;

/**
 * R2 holds links, pictures and answers under a prefix each. Pictures and answers are not under `s/`, because everything
 * there without a readable expiry counts as expired.
 */
export const KEY_PREFIX = 's/';
export const FILE_PREFIX = 'f/';
export const MARK_PREFIX = 'm/';
/** How many objects one cron run looks at at most; what is past them goes by the 31-day rule of the bucket. */
export const SWEEP_PAGE = 1000;
export const SWEEP_MAX_PAGES = 50;
/** How many links that are gone one run asks for by name, so a run stays inside the 1,000 storage calls a Worker has. */
export const SWEEP_MAX_LOST = 500;
