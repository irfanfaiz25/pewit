import { test as base, type Page } from '@playwright/test';
import { fileAad, markToken, seal, toBase64Url, tokenHash } from '../format.mjs';

/** A doc for the browser tests: every kind of thing the viewer does something with. */
export const SAMPLE = `# Plan

## Overview

Some *text* with a [link to a heading](#details), a [file link](other.md) and an [outside link](https://example.com/page).

> [!WARNING]
> Be careful.

## Details

| ID | Description | Status |
|----|-------------|--------|
| MOB-008 | A long description that needs room to be read in full | Done |
| MOB-009 | Another one | Open |

\`\`\`js
// note
export const add = (a, b) => a + b;
\`\`\`

## Tasks

- [x] write
- [ ] ship
- [ ] celebrate

## Accents

Catatan 📝 — “kutipan” 日本語 ñ
`;

/** Seals `markdown` the way Pewit does and stores it through the API; returns the path to open. */
export async function makeLink(
  baseURL: string,
  markdown: string,
  title = 'Plan',
  docs: { title: string; markdown: string }[] = [],
): Promise<{ path: string; id: string; key: string }> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  // With other docs the payload is version 2 (D-090), numbered 1 up like Pewit numbers them.
  const payload = JSON.stringify({
    v: docs.length > 0 ? 2 : 1,
    kind: 'doc',
    title,
    markdown,
    sharedAt: Date.now(),
    ...(docs.length > 0 && { docs: docs.map((doc, i) => ({ id: String(i + 1), ...doc })) }),
  });
  const blob = await seal(key, new TextEncoder().encode(payload));
  const response = await fetch(`${baseURL}/api/v1/shares?expiresInDays=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'cf-connecting-ip': randomAddress() },
    body: blob,
  });
  if (response.status !== 201) throw new Error(`create failed: ${response.status}`);
  const { id } = (await response.json()) as { id: string };
  return { path: `/d/${id}#${toBase64Url(key)}`, id, key: toBase64Url(key) };
}

/** Seals a list of todos (payload version 3, D-091) and stores it; returns the path to open. */
export async function makeListLink(
  baseURL: string,
  title: string,
  items: {
    key: string;
    title: string;
    due?: string;
    time?: string;
    done: boolean;
    starred: boolean;
  }[],
): Promise<{ path: string }> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const payload = JSON.stringify({ v: 3, kind: 'todos', title, sharedAt: Date.now(), items });
  const blob = await seal(key, new TextEncoder().encode(payload));
  const response = await fetch(`${baseURL}/api/v1/shares?expiresInDays=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'cf-connecting-ip': randomAddress() },
    body: blob,
  });
  if (response.status !== 201) throw new Error(`create failed: ${response.status}`);
  const { id } = (await response.json()) as { id: string };
  return { path: `/d/${id}#${toBase64Url(key)}` };
}

/** Each test uses its own address, so the rate limit of one never counts against another. */
export function randomAddress(): string {
  const n = () => Math.floor(Math.random() * 250) + 1;
  return `198.51.${n()}.${n()}`;
}

/**
 * `test`, with every request of a test sent from its own made-up client address. The service limits requests per
 * address (120 a minute for reads), and a whole run from one address would be stopped by its own limit.
 */
export const test = base.extend({
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'cf-connecting-ip': randomAddress() });
  },
});
export { expect } from '@playwright/test';

/** A picture the browsers can open: `width` by `height`, one colour. */
export async function pngOf(page: Page, width: number, height: number): Promise<Uint8Array> {
  const bytes = await page.evaluate(
    async ([w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.fillStyle = '#4a7';
      context.fillRect(0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      return [...new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0))];
    },
    [width, height] as const,
  );
  return Uint8Array.from(bytes);
}

export interface FindingsLink {
  path: string;
  id: string;
  /** Puts another list behind the link, as Pewit's "Update link" does. */
  update: (items: object[], answers?: boolean, replies?: boolean) => Promise<void>;
  remove: () => Promise<void>;
}

/** Seals a list of findings (payload version 4, D-157) with its pictures and stores it, the way Pewit does. */
export async function makeFindingsLink(
  baseURL: string,
  title: string,
  items: object[],
  pictures: Record<string, Uint8Array> = {},
  /** Whether developers can write on it (D-187). */
  writable = false,
): Promise<FindingsLink> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const hash = await tokenHash(await markToken(key));
  const sealed = (list: object[], answers: boolean, replies = writable) =>
    seal(
      key,
      new TextEncoder().encode(
        JSON.stringify({
          v: 4,
          kind: 'findings',
          title,
          sharedAt: Date.now(),
          answers,
          ...(replies && { replies }),
          items: list,
        }),
      ),
    );
  const call = async (path: string, method: string, headers: object, body?: Uint8Array) => {
    const response = await fetch(`${baseURL}/api/v1/shares${path}`, {
      method,
      headers: {
        'content-type': 'application/octet-stream',
        'cf-connecting-ip': randomAddress(),
        ...headers,
      },
      ...(body && { body: body as Uint8Array<ArrayBuffer> }),
    });
    if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status}`);
    return response;
  };
  const made = await call(
    '?expiresInDays=1',
    'POST',
    { 'x-pewit-mark-hash': hash },
    await sealed(items, true),
  );
  const { id, deleteToken } = (await made.json()) as { id: string; deleteToken: string };
  const owner = { authorization: `Bearer ${deleteToken}` };
  for (const [file, bytes] of Object.entries(pictures))
    await call(
      `/${id}/files/${file}`,
      'PUT',
      owner,
      await seal(key, bytes, undefined, fileAad(file)),
    );
  return {
    path: `/d/${id}#${toBase64Url(key)}`,
    id,
    update: async (list, answers = true, replies = writable) => {
      await call(
        `/${id}`,
        'PUT',
        { ...owner, 'x-pewit-mark-hash': answers ? hash : 'none' },
        await sealed(list, answers, replies),
      );
    },
    remove: async () => {
      await call(`/${id}`, 'DELETE', owner);
    },
  };
}
