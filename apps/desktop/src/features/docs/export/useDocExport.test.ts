import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportApi } from '@/lib/ipc/export';
import { NOTE_MS, useDocExport } from './useDocExport';

function fakeApi(overrides: Partial<ExportApi> = {}) {
  return {
    saveMarkdown: vi.fn(() => Promise.resolve('/Users/me/Desktop/plan.md')),
    copyRichText: vi.fn(() => Promise.resolve(true)),
    copyText: vi.fn(() => Promise.resolve(true)),
    openReader: vi.fn(() => Promise.resolve()),
    print: vi.fn(() => Promise.resolve()),
    exportPdf: vi.fn(() => Promise.resolve<string | null>('/Users/me/Desktop/plan.pdf')),
    openLink: vi.fn(() => Promise.resolve()),
    ...overrides,
  } satisfies ExportApi;
}

function setup(api: ExportApi, text = '# Plan\n\n**bold** <script>x</script>') {
  const flush = vi.fn(() => Promise.resolve());
  const hook = renderHook(() =>
    useDocExport(api, { docId: 'd1', fileName: 'plan.md', getText: () => text, flush }),
  );
  return { ...hook, flush };
}

describe('useDocExport', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves a copy with the file name and the text on screen, and says where', async () => {
    const api = fakeApi();
    const { result } = setup(api);
    await act(async () => result.current.saveMarkdown());
    expect(api.saveMarkdown).toHaveBeenCalledWith(
      'plan.md',
      '# Plan\n\n**bold** <script>x</script>',
    );
    expect(result.current.note).toEqual({ kind: 'ok', key: 'saved', name: 'plan.md' });
  });

  it('says nothing when the save dialog was cancelled', async () => {
    const { result } = setup(fakeApi({ saveMarkdown: vi.fn(() => Promise.resolve(null)) }));
    await act(async () => result.current.saveMarkdown());
    expect(result.current.note).toBeNull();
  });

  it('says why a save failed', async () => {
    const { result } = setup(
      fakeApi({ saveMarkdown: vi.fn(() => Promise.reject('write_failed')) }),
    );
    await act(async () => result.current.saveMarkdown());
    expect(result.current.note).toEqual({ kind: 'error', key: 'write_failed' });
  });

  it('shows an unknown failure as a general one', async () => {
    const { result } = setup(
      fakeApi({ saveMarkdown: vi.fn(() => Promise.reject(new Error('x'))) }),
    );
    await act(async () => result.current.saveMarkdown());
    expect(result.current.note).toEqual({ kind: 'error', key: 'failed' });
  });

  it('copies the Markdown exactly as it is', async () => {
    const api = fakeApi();
    const { result } = setup(api);
    await act(async () => result.current.copyMarkdown());
    expect(api.copyText).toHaveBeenCalledWith('# Plan\n\n**bold** <script>x</script>');
    expect(result.current.note).toEqual({ kind: 'ok', key: 'copiedMarkdown' });
  });

  it('copies rich text that has been rendered and cleaned, with the Markdown as the plain version', async () => {
    const api = fakeApi();
    const { result } = setup(api);
    await act(async () => result.current.copyRichText());
    const [html, plain] = vi.mocked(api.copyRichText).mock.calls[0] ?? [];
    expect(html).toContain('<h1>Plan</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(plain).toBe('# Plan\n\n**bold** <script>x</script>');
    expect(result.current.note).toEqual({ kind: 'ok', key: 'copiedRichText' });
  });

  it('says so when the clipboard refused, and when it threw', async () => {
    const refused = setup(fakeApi({ copyText: vi.fn(() => Promise.resolve(false)) }));
    await act(async () => refused.result.current.copyMarkdown());
    expect(refused.result.current.note).toEqual({ kind: 'error', key: 'copyFailed' });
    const thrown = setup(fakeApi({ copyRichText: vi.fn(() => Promise.reject(new Error('x'))) }));
    await act(async () => thrown.result.current.copyRichText());
    expect(thrown.result.current.note).toEqual({ kind: 'error', key: 'copyFailed' });
  });

  it('saves the doc before it opens the reading view', async () => {
    const api = fakeApi();
    const { result, flush } = setup(api);
    const order: string[] = [];
    flush.mockImplementation(() => Promise.resolve(void order.push('flush')));
    vi.mocked(api.openReader).mockImplementation(() => Promise.resolve(void order.push('open')));
    await act(async () => result.current.openReader());
    expect(order).toEqual(['flush', 'open']);
    expect(api.openReader).toHaveBeenCalledWith('d1');
  });

  it('saves a PDF with the file name, and says where', async () => {
    const api = fakeApi({ exportPdf: vi.fn(() => Promise.resolve('/Users/me/Desktop/plan.pdf')) });
    const { result } = setup(api);
    await act(async () => result.current.exportPdf());
    expect(api.exportPdf).toHaveBeenCalledWith('plan.md');
    expect(result.current.note).toEqual({ kind: 'ok', key: 'savedPdf', name: 'plan.pdf' });
  });

  it('says nothing when the PDF dialog was cancelled, and why a PDF failed', async () => {
    const cancelled = setup(fakeApi({ exportPdf: vi.fn(() => Promise.resolve(null)) }));
    await act(async () => cancelled.result.current.exportPdf());
    expect(cancelled.result.current.note).toBeNull();
    const failed = setup(fakeApi({ exportPdf: vi.fn(() => Promise.reject('failed')) }));
    await act(async () => failed.result.current.exportPdf());
    expect(failed.result.current.note).toEqual({ kind: 'error', key: 'failed' });
  });

  it('opens a link from the text, and says so when it cannot be opened', async () => {
    const api = fakeApi();
    const { result } = setup(api);
    await act(async () => result.current.openLink('https://example.com/'));
    expect(api.openLink).toHaveBeenCalledWith('https://example.com/');
    expect(result.current.note).toBeNull();

    const failing = fakeApi({ openLink: vi.fn(() => Promise.reject('open_failed')) });
    const broken = setup(failing);
    await act(async () => broken.result.current.openLink('https://example.com/'));
    expect(broken.result.current.note).toEqual({ kind: 'error', key: 'linkFailed' });
  });

  it('prints, and reports a failure', async () => {
    const api = fakeApi({ print: vi.fn(() => Promise.reject('failed')) });
    const { result } = setup(api);
    await act(async () => result.current.print());
    expect(result.current.note).toEqual({ kind: 'error', key: 'failed' });
  });

  it('lets the note go after a few seconds', async () => {
    const { result } = setup(fakeApi());
    await act(async () => result.current.copyMarkdown());
    expect(result.current.note).not.toBeNull();
    act(() => vi.advanceTimersByTime(NOTE_MS));
    expect(result.current.note).toBeNull();
  });
});
