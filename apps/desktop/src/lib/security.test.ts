// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The security settings that SECURITY.md promises, checked where they are written: the content
 * security policy and the window permissions. A change that widens them has to change this test,
 * and so has to be seen and argued for in review.
 */

const tauri = join(__dirname, '..', '..', 'src-tauri');
const config = JSON.parse(readFileSync(join(tauri, 'tauri.conf.json'), 'utf8')) as {
  app: { security: { csp: string; devCsp: string } };
};

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0] !== '' && parts[0] !== undefined)
      .map(([name, ...values]) => [name as string, values]),
  );
}

describe('content security policy', () => {
  const csp = directives(config.app.security.csp);

  it('allows scripts only from the app itself, and never eval', () => {
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(config.app.security.csp).not.toContain('unsafe-eval');
  });

  it('shuts the doors nothing needs', () => {
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'none'"]);
    expect(csp.get('frame-src')).toEqual(["'none'"]);
    expect(csp.get('form-action')).toEqual(["'none'"]);
  });

  it('lets the page talk only to the native side, and load only embedded images', () => {
    expect(csp.get('connect-src')).toEqual(['ipc:', 'http://ipc.localhost']);
    expect(csp.get('img-src')).toEqual(["'self'", 'data:']);
    // A recording of a finding, from bytes the page got from the native side.
    expect(csp.get('media-src')).toEqual(['blob:']);
    expect(csp.get('default-src')).toEqual(["'self'"]);
  });

  it('names no address of the internet, in the app or in development', () => {
    for (const policy of [config.app.security.csp, config.app.security.devCsp]) {
      const hosts = [...policy.matchAll(/(?:https?|wss?):\/\/([^\s;/:]+)/g)].map((m) => m[1]);
      for (const host of hosts) expect(['ipc.localhost', 'localhost']).toContain(host);
    }
    expect(config.app.security.csp).not.toMatch(/localhost:\d/);
  });

  it('is the one SECURITY.md shows', () => {
    const doc = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'docs', 'SECURITY.md'),
      'utf8',
    );
    const shown = /```\n(default-src[\s\S]*?)\n```/.exec(doc)?.[1] ?? '';
    expect(directives(shown)).toEqual(csp);
  });
});

describe('what each window may ask of the system', () => {
  const dir = join(tauri, 'capabilities');
  const capabilities = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map(
      (name) =>
        JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
          identifier: string;
          windows: string[];
          permissions: string[];
        },
    );

  it('has one capability per kind of window, for known windows only', () => {
    expect(capabilities.map((c) => c.identifier).sort()).toEqual([
      'editor',
      'finding',
      'main',
      'notch',
      'note',
      'reader',
      'record',
      'sticky',
      'taking',
      'zoom',
    ]);
    const windows = capabilities.flatMap((c) => c.windows).sort();
    expect(windows).toEqual([
      'editor-*',
      'finding-*',
      'main',
      'notch',
      'note-*',
      'reader-*',
      'record-*',
      'sticky',
      'taking',
      'zoom-*',
    ]);
  });

  it('gives no window a "default" bundle, only the named permissions it needs', () => {
    for (const capability of capabilities) {
      for (const permission of capability.permissions) {
        expect(permission, capability.identifier).not.toMatch(/:default$/);
        // Plain permissions of the window, or Pewit's own commands (see `ipc/permissions.test.ts`).
        expect(permission, capability.identifier).toMatch(
          /^(core:(event|window):allow-[a-z-]+|pewit-[a-z-]+|allow-[a-z-]+)$/,
        );
      }
    }
  });

  it('lets no window send events to others, or touch other windows beyond its own title, drag and close', () => {
    const all = capabilities.flatMap((c) => c.permissions).filter((p) => p.startsWith('core:'));
    const allowed = new Set([
      'core:event:allow-listen',
      'core:event:allow-unlisten',
      'core:window:allow-set-title',
      'core:window:allow-destroy',
      'core:window:allow-start-dragging',
    ]);
    for (const permission of all) expect(allowed.has(permission), permission).toBe(true);
  });

  it('gives only the editor and reader the right to close themselves, and only the panels with a header of their own to drag', () => {
    const by = Object.fromEntries(capabilities.map((c) => [c.identifier, c.permissions]));
    expect(by.main).not.toContain('core:window:allow-destroy');
    expect(by.notch).not.toContain('core:window:allow-destroy');
    expect(by.sticky).not.toContain('core:window:allow-destroy');
    expect(by.finding).not.toContain('core:window:allow-destroy');
    expect(by.main).not.toContain('core:window:allow-start-dragging');
    expect(by.notch).not.toContain('core:window:allow-start-dragging');
    expect(by.editor).not.toContain('core:window:allow-start-dragging');
  });

  it('uses no plugin that reaches files, programs or the network from the page', () => {
    const manifest = readFileSync(join(tauri, 'Cargo.toml'), 'utf8');
    for (const plugin of ['shell', 'fs', 'http', 'opener', 'dialog', 'process', 'websocket']) {
      expect(manifest, plugin).not.toMatch(new RegExp(`^tauri-plugin-${plugin}\\b`, 'm'));
    }
  });

  it('uses the updater only as a library from Rust, never as a plugin the pages can call (D-061)', () => {
    const lib = readFileSync(join(tauri, 'src', 'lib.rs'), 'utf8');
    expect(lib).not.toMatch(/tauri_plugin_updater::Builder/);
    expect(lib).not.toMatch(/\.plugin\(\s*tauri_plugin_updater/);
    const capabilities = readdirSync(join(tauri, 'capabilities'))
      .map((file) => readFileSync(join(tauri, 'capabilities', file), 'utf8'))
      .join('\n');
    expect(capabilities).not.toContain('updater:');
  });
});
