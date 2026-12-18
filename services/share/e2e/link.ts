import { test as base } from '@playwright/test';
import { seal, toBase64Url } from '../format.mjs';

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
