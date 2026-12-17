// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The page and the native side only meet through command names and their data. The data is typed
 * from Rust (`generated/`); the names are plain strings, so this test keeps the two lists equal: a
 * typo in a name, a command that was removed, or a command nobody calls fails here, not for a user.
 */

const root = join(__dirname, '..', '..', '..'); // apps/desktop

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** The commands registered with `generate_handler!` in `lib.rs`. */
function registered(): string[] {
  const lib = readFileSync(join(root, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const list = /generate_handler!\[([\s\S]*?)\]\)/.exec(lib)?.[1] ?? '';
  return list
    .split(',')
    .map((entry) => entry.trim().split('::').pop() ?? '')
    .filter((name) => name !== '')
    .sort();
}

/** The commands the page calls: `invoke('name'` and `invoke<Type>('name'`. */
function called(): string[] {
  const names = new Set<string>();
  for (const file of sourceFiles(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/invoke\s*(?:<[^()]*?>)?\s*\(\s*'([a-z0-9_]+)'/g)) {
      if (match[1]) names.add(match[1]);
    }
  }
  return [...names].sort();
}

/**
 * Registered commands the page never calls, each with the reason. Keep this list short: a command
 * nobody calls is dead code with a way in from the page.
 */
const NOT_CALLED_BY_THE_PAGE: Record<string, string> = {
  // Share links (D-078): the backend of Phase 11C. The UI that calls these is 11D, which removes these lines.
  shares_list: '11D: the Shared marks and Settings → Shared links',
  share_create: '11D: the Share dialog',
  share_update: '11D: "Update link"',
  share_revoke: '11D: "Remove link"',
  share_copy_link: '11D: "Copy link"',
  shares_enabled: '11D: hides Share when it is off',
  shares_set_enabled: '11D: the setting in Settings',
};

describe('the commands between the page and the native side', () => {
  it('finds both lists (the parsing itself works)', () => {
    expect(registered().length).toBeGreaterThan(60);
    expect(called().length).toBeGreaterThan(60);
    expect(registered()).toContain('todos_create');
    expect(called()).toContain('todos_create');
  });

  it('calls only commands that exist', () => {
    const missing = called().filter((name) => !registered().includes(name));
    expect(missing).toEqual([]);
  });

  it('registers only commands that the page calls, or that are listed with a reason', () => {
    const unused = registered().filter(
      (name) => !called().includes(name) && !(name in NOT_CALLED_BY_THE_PAGE),
    );
    expect(unused).toEqual([]);
  });

  it('has no entry in the exceptions list that is not needed any more', () => {
    for (const name of Object.keys(NOT_CALLED_BY_THE_PAGE)) {
      expect(registered(), name).toContain(name);
      expect(called(), name).not.toContain(name);
    }
  });
});
