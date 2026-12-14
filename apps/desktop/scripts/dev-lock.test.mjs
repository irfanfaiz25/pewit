import { describe, expect, it } from 'vitest';
import { classifyPortHolder, parseCwd, parsePsLine } from './dev-lock.mjs';

const project = '/Users/me/pewit/apps/desktop';
const viteCommand = `node ${project}/node_modules/.bin/../vite/bin/vite.js`;

describe('classifyPortHolder', () => {
  it('treats a project Vite server without a parent as stale', () => {
    expect(classifyPortHolder({ ppid: 1, command: viteCommand }, project)).toBe('stale');
  });

  it('treats a project Vite server that still has a parent as live', () => {
    expect(classifyPortHolder({ ppid: 4242, command: viteCommand }, project)).toBe('live');
  });

  it('recognizes a server started with a relative path by its working directory', () => {
    const info = { ppid: 1, command: 'node node_modules/vite/bin/vite.js', cwd: project };
    expect(classifyPortHolder(info, project)).toBe('stale');
  });

  it('treats a server owned by an orphaned wrapper as stale', () => {
    const wrapper = { ppid: 1, command: 'node scripts/dev-web.mjs' };
    expect(classifyPortHolder({ ppid: 4242, command: viteCommand }, project, wrapper)).toBe(
      'stale',
    );
  });

  it('keeps a server owned by a wrapper that still has its parent', () => {
    const wrapper = { ppid: 777, command: 'node scripts/dev-web.mjs' };
    expect(classifyPortHolder({ ppid: 4242, command: viteCommand }, project, wrapper)).toBe('live');
  });

  it('keeps a server whose parent is something else that is orphaned', () => {
    const other = { ppid: 1, command: 'zsh -l' };
    expect(classifyPortHolder({ ppid: 4242, command: viteCommand }, project, other)).toBe('live');
  });

  it('never touches other programs or other projects', () => {
    expect(classifyPortHolder({ ppid: 1, command: 'node /other/app/vite.js' }, project)).toBe(
      'foreign',
    );
    expect(classifyPortHolder({ ppid: 1, command: 'python3 -m http.server 1420' }, project)).toBe(
      'foreign',
    );
  });
});

describe('parsePsLine', () => {
  it('parses ppid and command', () => {
    expect(parsePsLine('  1 node /x/vite.js ')).toEqual({ ppid: 1, command: 'node /x/vite.js' });
  });

  it('returns null for empty or malformed output', () => {
    expect(parsePsLine('')).toBeNull();
    expect(parsePsLine('garbage')).toBeNull();
  });
});

describe('parseCwd', () => {
  it('reads the path from lsof -Fn output', () => {
    expect(parseCwd('p123\nfcwd\nn/Users/me/pewit/apps/desktop\n')).toBe(
      '/Users/me/pewit/apps/desktop',
    );
  });

  it('returns undefined when there is no path', () => {
    expect(parseCwd('')).toBeUndefined();
  });
});
