import type { Env } from './env';
import {
  FILE_PREFIX,
  KEY_PREFIX,
  MARK_PREFIX,
  SWEEP_MAX_LOST,
  SWEEP_MAX_PAGES,
  SWEEP_PAGE,
} from './limits';
import { linkKey } from './parts';
import { isExpired, readMeta } from './shares';

/** Walks the objects under a prefix, a page at a time, up to the limit of one run. */
async function eachPage(
  env: Env,
  prefix: string,
  options: Pick<R2ListOptions, 'include'>,
  visit: (objects: R2Object[]) => Promise<void>,
): Promise<void> {
  let cursor: string | undefined;
  for (let page = 0; page < SWEEP_MAX_PAGES; page += 1) {
    const listed = await env.SHARES.list({ prefix, limit: SWEEP_PAGE, cursor, ...options });
    await visit(listed.objects);
    if (!listed.truncated) return;
    cursor = listed.cursor;
  }
}

/**
 * The daily clean-up: removes links whose expiry has passed, and pictures and answers whose link is gone. Reads already
 * treat them as gone, and the bucket's own 31-day rule is the backstop, so this only keeps the bucket small. Returns how
 * many objects it removed.
 */
export async function sweepExpired(env: Env, now: number): Promise<number> {
  let removed = 0;
  const remove = async (keys: string[]) => {
    if (keys.length > 0) await env.SHARES.delete(keys);
    removed += keys.length;
  };

  const live = new Set<string>();
  await eachPage(env, KEY_PREFIX, { include: ['customMetadata'] }, async (objects) => {
    const stale: string[] = [];
    for (const { key, customMetadata } of objects) {
      if (isExpired(readMeta(customMetadata), now)) stale.push(key);
      else live.add(key.slice(KEY_PREFIX.length));
    }
    await remove(stale);
  });

  // A link made since, or past the last page above, is not in `live`. So a part is only removed after asking for its
  // link itself, once per link.
  const lost = new Set<string>();
  const isLost = async (id: string): Promise<boolean> => {
    if (live.has(id)) return false;
    if (lost.has(id)) return true;
    if (lost.size >= SWEEP_MAX_LOST) return false; // the next run
    if ((await env.SHARES.head(linkKey(id))) !== null) {
      live.add(id);
      return false;
    }
    lost.add(id);
    return true;
  };
  for (const prefix of [FILE_PREFIX, MARK_PREFIX]) {
    await eachPage(env, prefix, {}, async (objects) => {
      const stale: string[] = [];
      for (const { key } of objects) {
        const id = key.slice(prefix.length).split('/', 1)[0] ?? '';
        if (await isLost(id)) stale.push(key);
      }
      await remove(stale);
    });
  }
  return removed;
}
