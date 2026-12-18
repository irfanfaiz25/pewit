// Builds `pewit-mcp` (the stdio helper agents start, D-094) in release mode and puts it where Tauri's `externalBin`
// expects it: `src-tauri/binaries/pewit-mcp-<target triple>`. Run before every `tauri build` (beforeBuildCommand), so
// the bundle always carries the real helper, signed with the app.

import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tauriDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri');

/** The machine's own target triple, from `rustc -vV`. */
function hostTriple() {
  const info = execFileSync('rustc', ['-vV'], { encoding: 'utf8' });
  const host = /^host: (.+)$/m.exec(info)?.[1];
  if (!host) throw new Error('rustc -vV did not say the host triple');
  return host.trim();
}

const host = hostTriple();
// Tauri tells its before-commands which target it builds for; a cross build needs `--target`.
const triple = process.env.TAURI_ENV_TARGET_TRIPLE || host;
const cross = triple !== host;
const args = [
  'build',
  '--release',
  '-p',
  'pewit-mcp-helper',
  '--manifest-path',
  join(tauriDir, 'Cargo.toml'),
];
if (cross) args.push('--target', triple);
execFileSync('cargo', args, { stdio: 'inherit' });

const built = join(tauriDir, 'target', ...(cross ? [triple] : []), 'release', 'pewit-mcp-helper');
const target = join(tauriDir, 'binaries', `pewit-mcp-${triple}`);
mkdirSync(dirname(target), { recursive: true });
copyFileSync(built, target);
chmodSync(target, 0o755);
console.log(`pewit-mcp -> ${target}`);
