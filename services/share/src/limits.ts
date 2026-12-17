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

/** R2 holds shares under this prefix, so the cron can list only them. */
export const KEY_PREFIX = 's/';
/** How many objects one cron run looks at at most; the next run continues (objects also expire on their own). */
export const SWEEP_PAGE = 1000;
export const SWEEP_MAX_PAGES = 50;
