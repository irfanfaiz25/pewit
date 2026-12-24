import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UsageApi } from '@/lib/ipc/usage';
import { linkView } from './fixtures';
import { useClaudeLink } from './useClaudeLink';

function api(patch: Partial<Pick<UsageApi, 'claudeLinkGet' | 'claudeLinkSet'>> = {}) {
  return {
    claudeLinkGet: vi.fn(() => Promise.resolve(linkView())),
    claudeLinkSet: vi.fn((enabled: boolean) =>
      Promise.resolve(linkView({ state: enabled ? 'on' : 'off' })),
    ),
    ...patch,
  } as unknown as UsageApi;
}

describe('useClaudeLink', () => {
  it('reads nothing until it is needed', async () => {
    const fake = api();
    renderHook(() => useClaudeLink(fake, false));
    await Promise.resolve();
    expect(fake.claudeLinkGet).not.toHaveBeenCalled();
  });

  it('reads where it stands and turns it on', async () => {
    const fake = api();
    const { result } = renderHook(() => useClaudeLink(fake, true));
    await waitFor(() => expect(result.current.view?.state).toBe('off'));
    await act(async () => {
      await result.current.set(true);
    });
    expect(fake.claudeLinkSet).toHaveBeenCalledWith(true);
    expect(result.current.view?.state).toBe('on');
    expect(result.current.stuck).toBe(false);
  });

  it('reads it again when Agent usage is turned off', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(linkView({ state: 'on' }))
      .mockResolvedValue(linkView({ state: 'off' }));
    const fake = api({ claudeLinkGet: get as never });
    const { result, rerender } = renderHook(({ on }) => useClaudeLink(fake, true, on), {
      initialProps: { on: true },
    });
    await waitFor(() => expect(result.current.view?.state).toBe('on'));
    rerender({ on: false });
    await waitFor(() => expect(result.current.view?.state).toBe('off'));
  });

  it('says it is stuck when turning off left the line (the file was edited)', async () => {
    const fake = api({
      claudeLinkSet: vi.fn(() => Promise.resolve(linkView({ state: 'on' }))) as never,
    });
    const { result } = renderHook(() => useClaudeLink(fake, true));
    await waitFor(() => expect(result.current.view).not.toBeNull());
    await act(async () => {
      await result.current.set(false);
    });
    expect(result.current.stuck).toBe(true);
  });

  it('reports a failure without losing what it knew', async () => {
    const fake = api({ claudeLinkSet: vi.fn(() => Promise.reject(new Error('x'))) as never });
    const { result } = renderHook(() => useClaudeLink(fake, true));
    await waitFor(() => expect(result.current.view).not.toBeNull());
    await act(async () => {
      await result.current.set(true);
    });
    expect(result.current.failed).toBe(true);
    expect(result.current.view?.state).toBe('off');
    expect(result.current.busy).toBe(false);
  });
});
