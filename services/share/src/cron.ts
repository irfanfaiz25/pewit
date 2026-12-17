import type { Env } from './env';
import { KEY_PREFIX, SWEEP_MAX_PAGES, SWEEP_PAGE } from './limits';
import { isExpired, readMeta } from './shares';

/**
 * The daily clean-up: removes shares whose expiry has passed. Reads already treat them as gone, and the bucket's
 * own 31-day rule is the backstop, so this only keeps the bucket small. Returns how many it removed.
 */
export async function sweepExpired(env: Env, now: number): Promise<number> {
  let removed = 0;
  let cursor: string | undefined;
  for (let page = 0; page < SWEEP_MAX_PAGES; page += 1) {
    const listed = await env.SHARES.list({
      prefix: KEY_PREFIX,
      limit: SWEEP_PAGE,
      cursor,
      include: ['customMetadata'],
    });
    const stale = listed.objects
      .filter((object) => isExpired(readMeta(object.customMetadata), now))
      .map((object) => object.key);
    if (stale.length > 0) {
      await env.SHARES.delete(stale);
      removed += stale.length;
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  return removed;
}
