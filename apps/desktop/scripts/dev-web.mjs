// Starts the Vite dev server for `tauri dev`, and cleans up after itself.
//
// Why: if an earlier `pnpm dev` was not stopped cleanly (terminal closed, process killed), its Vite
// server is left running without a parent and keeps port 1420, so the next run fails with
// "Found another Vite dev process for this project". This wrapper
//   1. stops such a leftover server of this project (parent gone),
//   2. refuses with a clear message if a live dev server or another program holds the port,
//   3. forwards Ctrl+C, terminal close and termination to Vite so it never outlives this process.
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { classifyPortHolder, parseCwd, parsePsLine } from './dev-lock.mjs';

const PORT = 1420;
const projectDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  const pids = run('lsof', ['-nP', `-tiTCP:${PORT}`, '-sTCP:LISTEN'])
    .split('\n')
    .filter(Boolean)
    .map(Number);

  for (const pid of pids) {
    const info = parsePsLine(run('ps', ['-o', 'ppid=,command=', '-p', String(pid)]));
    if (!info) continue;
    info.cwd = parseCwd(run('lsof', ['-a', '-d', 'cwd', '-Fn', '-p', String(pid)]));
    const kind = classifyPortHolder(info, projectDir);

    if (kind === 'stale') {
      console.warn(`Stopping a leftover Vite server from an earlier run (PID ${pid}).`);
      process.kill(pid, 'SIGTERM');
      for (let waited = 0; waited < 3000; waited += 100) {
        await sleep(100);
        if (!run('lsof', ['-nP', `-tiTCP:${PORT}`, '-sTCP:LISTEN']).trim()) break;
      }
    } else if (kind === 'live') {
      console.error(
        `A Pewit dev server is already running (PID ${pid}). Stop it with Ctrl+C in its terminal, or run: kill ${pid}`,
      );
      process.exit(1);
    } else {
      console.error(`Port ${PORT} is used by another program (PID ${pid}): ${info.command}`);
      process.exit(1);
    }
  }
}

await freePort();

const vite = spawn(process.execPath, [join(projectDir, 'node_modules/vite/bin/vite.js')], {
  cwd: projectDir,
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => vite.kill(signal));
}
vite.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
