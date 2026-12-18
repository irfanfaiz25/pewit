import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadMarkdown, fileName, markdownBlob } from '../../viewer/download';

describe('fileName', () => {
  it.each([
    ['Plan', 'Plan.md'],
    ['Catatan harian 📝', 'Catatan-harian-📝.md'],
    ['Rencana: Q1/Q2 <draft>', 'Rencana-Q1-Q2-draft.md'],
    ['  padded  ', 'padded.md'],
    ['a\\b|c?d*e"f', 'a-b-c-d-e-f.md'],
    ['tab\there\nnewline', 'tab-here-newline.md'],
    ['..hidden', 'hidden.md'],
    ['../../etc/passwd', 'etc-passwd.md'],
    ['', 'document.md'],
    ['   ', 'document.md'],
    ['***', 'document.md'],
    ['\u0000‮', 'document.md'],
    ['日本語のメモ', '日本語のメモ.md'],
  ])('turns %j into %j', (title, expected) => {
    expect(fileName(title)).toBe(expected);
  });

  it('is never longer than 80 characters before .md, and never cuts the name into nothing', () => {
    expect(fileName('x'.repeat(500))).toBe(`${'x'.repeat(80)}.md`);
    expect(fileName(`${' '.repeat(100)}y`)).toBe('y.md');
  });

  it('never has a path separator or a control character, whatever the title', () => {
    for (const title of ['/', '\\', '..', '.', ':::', '\u0007bell', 'a b', 'a​b']) {
      const name = fileName(title);
      expect(name).toMatch(/^[^/\\:*?"<>|\p{Cc}\p{Cf}]+\.md$/u);
      expect(name.startsWith('.')).toBe(false);
    }
  });
});

describe('markdownBlob', () => {
  const same = async (text: string) => {
    const bytes = new Uint8Array(await markdownBlob(text).arrayBuffer());
    expect([...bytes]).toEqual([...new TextEncoder().encode(text)]);
  };

  it('holds the markdown byte for byte, without a byte-order mark', async () => {
    await same('# Title\n\nSome *text*.\n');
    const bytes = new Uint8Array(await markdownBlob('x').arrayBuffer());
    expect(bytes[0]).toBe(0x78);
  });

  it('keeps non-ASCII text, emoji, line endings and trailing space exactly', async () => {
    await same('Catatan 📝 — “quotes” 日本語 ñ\r\nsecond line  \r\n\ttabbed\n\n');
    await same('\u0000   ﻿ in the middle');
    await same('');
  });

  it('keeps a document as large as the page allows', async () => {
    await same('é'.repeat(500_000) + '\n');
  });

  it('is marked as markdown in UTF-8', () => {
    expect(markdownBlob('x').type).toBe('text/markdown;charset=utf-8');
  });
});

describe('downloadMarkdown', () => {
  let made: Blob[];
  let revoked: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    made = [];
    revoked = [];
    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => {
        made.push(blob);
        return `blob:test/${made.length}`;
      },
      revokeObjectURL: (url: string) => revoked.push(url),
    });
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('clicks a download link named after the title, then lets the address go', async () => {
    const clicks: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push({ href: this.href, download: this.download });
    });
    downloadMarkdown('# Hi\n', 'My plan');
    expect(clicks).toEqual([{ href: 'blob:test/1', download: 'My-plan.md' }]);
    expect(await made[0]?.text()).toBe('# Hi\n');
    // The link is removed again, and the address is let go later.
    expect(document.querySelector('a')).toBeNull();
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(revoked).toEqual(['blob:test/1']);
  });
});
