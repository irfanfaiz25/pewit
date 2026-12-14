// Pure helpers for scripts/dev-web.mjs (kept separate so they can be unit tested).

/**
 * Decides what to do with a process that holds the dev server port.
 *
 * - "stale":   a Vite server of this project whose parent is gone (ppid 1). Safe to stop.
 * - "live":    a Vite server of this project that still has a parent, so someone is using it.
 * - "foreign": anything else; never touch it.
 *
 * @param {{ ppid: number, command: string, cwd?: string }} info
 * @param {string} projectDir absolute path of apps/desktop
 * @returns {'stale' | 'live' | 'foreign'}
 */
export function classifyPortHolder(info, projectDir) {
  // A server is ours when it was started from this project: the command line names the project
  // (pnpm starts Vite with an absolute path) or its working directory is the project.
  const inProject = info.command.includes(projectDir) || info.cwd === projectDir;
  const isProjectVite = inProject && /\bvite\b/.test(info.command);
  if (!isProjectVite) return 'foreign';
  return info.ppid === 1 ? 'stale' : 'live';
}

/** Parses `ps -o ppid=,command=` output into `{ ppid, command }`, or null. */
export function parsePsLine(line) {
  const match = line.trim().match(/^(\d+)\s+(.*)$/);
  if (!match) return null;
  return { ppid: Number(match[1]), command: match[2] };
}

/** Parses `lsof -Fn` output for the working directory of a process, or undefined. */
export function parseCwd(output) {
  const line = output.split('\n').find((entry) => entry.startsWith('n/'));
  return line ? line.slice(1) : undefined;
}
