// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * One version for the whole app (D-049). The three files that carry it must agree, or a release
 * would be tagged with one number and report another in its About tab and its updater feed.
 */

const root = join(__dirname, '..', '..'); // apps/desktop
const text = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

describe('app version', () => {
  const fromPackage = (JSON.parse(text('package.json')) as { version: string }).version;
  const fromTauri = (JSON.parse(text('src-tauri', 'tauri.conf.json')) as { version: string })
    .version;
  const fromCargo = /^version = "([^"]+)"/m.exec(text('src-tauri', 'Cargo.toml'))?.[1];

  it('is the same in package.json, tauri.conf.json and Cargo.toml', () => {
    expect(fromTauri).toBe(fromPackage);
    expect(fromCargo).toBe(fromPackage);
  });

  it('is a semantic version', () => {
    expect(fromPackage).toMatch(SEMVER);
  });

  it('keeps an Unreleased section in the changelog', () => {
    const changelog = readFileSync(join(root, '..', '..', 'CHANGELOG.md'), 'utf8');
    expect(changelog).toMatch(/^## \[Unreleased\]/m);
  });
});
