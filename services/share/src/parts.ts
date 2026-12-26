import type { Env } from './env';
import { FILE_PREFIX, KEY_PREFIX, MARK_PREFIX, SWEEP_PAGE } from './limits';

// The bucket's keys. A link is `s/<id>`; what belongs to a list of findings (D-157) is beside it: its pictures
// (`f/<id>/<file>`) and the developers' answers (`m/<id>/<finding>`). A part counts only while its link does, so every
// read looks at the link first, and removing the link is enough to end all of them.

export const linkKey = (id: string) => `${KEY_PREFIX}${id}`;
export const filesOf = (id: string) => `${FILE_PREFIX}${id}/`;
export const marksOf = (id: string) => `${MARK_PREFIX}${id}/`;

/** Everything under a prefix. R2 may give less than a page when it includes metadata, so only `truncated` says it ends. */
export async function listAll(
  env: Env,
  prefix: string,
  options: Pick<R2ListOptions, 'include'> = {},
): Promise<R2Object[]> {
  const found: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.SHARES.list({ prefix, limit: SWEEP_PAGE, cursor, ...options });
    found.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return found;
}

/**
 * Whether one more part fits under a prefix. Two at the same moment can both pass, so this is a guard against abuse, not
 * an exact count.
 */
export async function hasRoom(env: Env, prefix: string, most: number): Promise<boolean> {
  return (await env.SHARES.list({ prefix, limit: most })).objects.length < most;
}

/** Removes a link and then its parts, in that order: once the link is gone nothing of it can be read. */
export async function removeLink(env: Env, id: string): Promise<void> {
  await env.SHARES.delete(linkKey(id));
  try {
    for (const prefix of [filesOf(id), marksOf(id)]) {
      const keys = (await listAll(env, prefix)).map((object) => object.key);
      for (let at = 0; at < keys.length; at += SWEEP_PAGE)
        await env.SHARES.delete(keys.slice(at, at + SWEEP_PAGE));
    }
  } catch {
    // The link is gone, which is what was asked for. The daily clean-up removes what is left of it.
  }
}
