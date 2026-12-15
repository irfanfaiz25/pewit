import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CaptureApi, CaptureOutcome } from '@/lib/ipc/capture';
import { useCapture, useCaptureShortcut, type CaptureResult } from './useCapture';

const outcome: CaptureOutcome = {
  text: 'Payment failed',
  codes: [{ payload: 'https://pewit.dev/pay/INV-2041', symbology: 'VNBarcodeSymbologyQR' }],
  copied: 'text',
  recognizeMs: 420,
};

function api(overrides: Partial<CaptureApi> = {}): CaptureApi {
  return {
    captureText: () => Promise.resolve(outcome),
    copyText: () => Promise.resolve(true),
    openLink: () => Promise.resolve(),
    openScreenRecordingSettings: () => Promise.resolve(),
    onStartRequested: () => Promise.resolve(() => {}),
    ...overrides,
  };
}

describe('useCapture', () => {
  it('goes from idle to running to done with the outcome', async () => {
    const { result } = renderHook(() => useCapture(api()));
    expect(result.current.state.status).toBe('idle');

    let ended: CaptureResult | undefined;
    await act(async () => {
      ended = await result.current.start();
    });
    expect(ended).toEqual({ status: 'done', outcome });
    expect(result.current.state).toEqual({ status: 'done', outcome });
  });

  it('shows running while the selection is open', async () => {
    let finish: (value: CaptureOutcome) => void = () => {};
    const pending = new Promise<CaptureOutcome>((resolve) => {
      finish = resolve;
    });
    const { result } = renderHook(() => useCapture(api({ captureText: () => pending })));

    act(() => void result.current.start());
    expect(result.current.state.status).toBe('running');
    await act(async () => finish(outcome));
    expect(result.current.state.status).toBe('done');
  });

  it('returns to idle when the user cancels the selection', async () => {
    const { result } = renderHook(() =>
      useCapture(api({ captureText: () => Promise.reject('cancelled') })),
    );
    let ended: CaptureResult | undefined;
    await act(async () => {
      ended = await result.current.start();
    });
    expect(ended?.status).toBe('idle');
    expect(result.current.state.status).toBe('idle');
  });

  it('keeps the error code, and falls back to capture_failed for unknown errors', async () => {
    const denied = renderHook(() =>
      useCapture(api({ captureText: () => Promise.reject('permission_denied') })),
    );
    await act(async () => {
      await denied.result.current.start();
    });
    expect(denied.result.current.state).toEqual({ status: 'error', code: 'permission_denied' });

    const unknown = renderHook(() =>
      useCapture(api({ captureText: () => Promise.reject(new Error('boom')) })),
    );
    await act(async () => {
      await unknown.result.current.start();
    });
    expect(unknown.result.current.state).toEqual({ status: 'error', code: 'capture_failed' });
  });

  it('copies, opens links and settings through the api, and can be dismissed', async () => {
    const copyText = vi.fn(() => Promise.resolve(true));
    const openLink = vi.fn(() => Promise.resolve());
    const openScreenRecordingSettings = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() =>
      useCapture(api({ copyText, openLink, openScreenRecordingSettings })),
    );
    await act(async () => {
      await result.current.start();
    });

    act(() => result.current.copy('abc'));
    act(() => result.current.openLink('https://pewit.dev'));
    act(() => result.current.openSettings());
    expect(copyText).toHaveBeenCalledWith('abc');
    expect(openLink).toHaveBeenCalledWith('https://pewit.dev');
    expect(openScreenRecordingSettings).toHaveBeenCalledOnce();

    act(() => result.current.dismiss());
    expect(result.current.state.status).toBe('idle');
  });
});

describe('useCapture while a capture is running', () => {
  it('ignores a second start instead of opening a second crosshair', async () => {
    let finish: (value: CaptureOutcome) => void = () => {};
    const captureText = vi.fn(
      () =>
        new Promise<CaptureOutcome>((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = renderHook(() => useCapture(api({ captureText })));
    let first: Promise<CaptureResult> | undefined;
    act(() => {
      first = result.current.start();
    });
    let second: CaptureResult | undefined;
    await act(async () => {
      second = await result.current.start();
    });
    expect(second?.status).toBe('running');
    expect(captureText).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish(outcome);
      await first;
    });
    expect(result.current.state.status).toBe('done');
    // After it ends a new capture can start again.
    await act(async () => {
      void result.current.start();
    });
    expect(captureText).toHaveBeenCalledTimes(2);
  });

  it('can be tried again after an error', async () => {
    const captureText = vi
      .fn<CaptureApi['captureText']>()
      .mockRejectedValueOnce('permission_denied')
      .mockResolvedValueOnce(outcome);
    const { result } = renderHook(() => useCapture(api({ captureText })));
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.state).toEqual({ status: 'error', code: 'permission_denied' });
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.state.status).toBe('done');
  });
});

describe('useCaptureShortcut', () => {
  it('calls the latest handler when the shortcut is pressed and stops listening on unmount', async () => {
    let press: () => void = () => {};
    const stop = vi.fn();
    const onStartRequested = vi.fn((callback: () => void) => {
      press = callback;
      return Promise.resolve(stop);
    });
    const first = vi.fn();
    const second = vi.fn();
    const stable = api({ onStartRequested });
    const { rerender, unmount } = renderHook(({ handler }) => useCaptureShortcut(stable, handler), {
      initialProps: { handler: first },
    });
    await waitFor(() => expect(onStartRequested).toHaveBeenCalledTimes(1));
    rerender({ handler: second });
    press();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(onStartRequested).toHaveBeenCalledTimes(1); // a new handler does not resubscribe
    unmount();
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });
});
