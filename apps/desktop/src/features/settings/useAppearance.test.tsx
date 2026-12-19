import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Appearance, AppearanceApi } from '@/lib/ipc/appearance';
import { applyAppearance, useAppearanceSync } from './useAppearance';

function makeApi(initial: Appearance) {
  let push: (appearance: Appearance) => void = () => {};
  const stop = vi.fn();
  const api: AppearanceApi = {
    get: vi.fn(() => Promise.resolve(initial)),
    set: vi.fn((next) => Promise.resolve(next)),
    onChanged: vi.fn((callback) => {
      push = callback;
      return Promise.resolve(stop);
    }),
  };
  return { api, stop, push: (next: Appearance) => push(next) };
}

describe('appearance in every window', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    vi.restoreAllMocks();
  });

  it('forces a theme and a language, and "system" and "auto" follow the Mac', async () => {
    applyAppearance({ theme: 'ink', language: 'id', markdownMarks: 'editing' });
    expect(document.documentElement).toHaveAttribute('data-theme', 'ink');
    await waitFor(() => expect(i18n.language).toBe('id'));

    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
    applyAppearance({ theme: 'system', language: 'auto', markdownMarks: 'editing' });
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    await waitFor(() => expect(i18n.language).toBe('en'));

    vi.spyOn(navigator, 'language', 'get').mockReturnValue('id-ID');
    applyAppearance({ theme: 'paper', language: 'auto', markdownMarks: 'editing' });
    await waitFor(() => expect(i18n.language).toBe('id'));
  });

  it('keeps a window that insists on a theme (the notch is always Ink) whatever is saved', async () => {
    const { api, push } = makeApi({ theme: 'paper', language: 'en', markdownMarks: 'editing' });
    renderHook(() => useAppearanceSync(api, 'ink'));
    // Ink at once, before the saved look is read.
    expect(document.documentElement).toHaveAttribute('data-theme', 'ink');
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await act(async () => {});
    expect(document.documentElement).toHaveAttribute('data-theme', 'ink');
    await waitFor(() => expect(api.onChanged).toHaveBeenCalled());
    act(() => push({ theme: 'paper', language: 'id', markdownMarks: 'editing' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'ink');
    await waitFor(() => expect(i18n.language).toBe('id'));
  });

  it('applies the saved look at start, follows a change from another window, and stops listening', async () => {
    const { api, stop, push } = makeApi({
      theme: 'paper',
      language: 'en',
      markdownMarks: 'editing',
    });
    const { unmount } = renderHook(() => useAppearanceSync(api));
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'paper'));

    push({ theme: 'ink', language: 'id', markdownMarks: 'editing' });
    expect(document.documentElement).toHaveAttribute('data-theme', 'ink');
    await waitFor(() => expect(i18n.language).toBe('id'));

    unmount();
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });

  it('keeps the look of the Mac when the saved one cannot be read', async () => {
    const api: AppearanceApi = {
      get: vi.fn(() => Promise.reject(new Error('x'))),
      set: vi.fn(),
      onChanged: vi.fn(() => Promise.resolve(() => {})),
    };
    renderHook(() => useAppearanceSync(api));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });
});
