import { useCallback, useEffect, useRef, useState } from 'react';
import {
  toCaptureErrorCode,
  type CaptureApi,
  type CaptureErrorCode,
  type CaptureOutcome,
} from '@/lib/ipc/capture';

export type CaptureState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; outcome: CaptureOutcome }
  | { status: 'error'; code: CaptureErrorCode };

/** How a `start` ended; `outcome` is there when the status is "done". */
export interface CaptureResult {
  status: CaptureState['status'];
  outcome?: CaptureOutcome;
}

export interface CaptureController {
  state: CaptureState;
  /**
   * Resolves with the final status; "idle" means the user cancelled the selection, and
   * "running" that a capture was already in progress (nothing was started).
   */
  start: () => Promise<CaptureResult>;
  dismiss: () => void;
  copy: (value: string) => void;
  openLink: (link: string) => void;
  openSettings: () => void;
}

/**
 * Calls `onStart` when the capture shortcut is pressed. `useCapture().start` ignores it while a
 * capture is already running, so two crosshairs never stack up.
 */
export function useCaptureShortcut(api: CaptureApi, onStart: () => void): void {
  const latest = useRef(onStart);
  useEffect(() => {
    latest.current = onStart;
  }, [onStart]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onStartRequested(() => latest.current())
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [api]);
}

/** Drives one capture at a time: select a region, recognize it, show the result. */
export function useCapture(api: CaptureApi): CaptureController {
  const [state, setState] = useState<CaptureState>({ status: 'idle' });

  const running = useRef(false);

  const start = useCallback(async () => {
    if (running.current) return { status: 'running' } as CaptureResult;
    running.current = true;
    setState({ status: 'running' });
    try {
      const outcome = await api.captureText();
      setState({ status: 'done', outcome });
      return { status: 'done', outcome } as CaptureResult;
    } catch (error) {
      const code = toCaptureErrorCode(error);
      if (code === 'cancelled') {
        setState({ status: 'idle' });
        return { status: 'idle' } as CaptureResult;
      }
      setState({ status: 'error', code });
      return { status: 'error' } as CaptureResult;
    } finally {
      running.current = false;
    }
  }, [api]);

  const dismiss = useCallback(() => setState({ status: 'idle' }), []);
  const copy = useCallback((value: string) => void api.copyText(value), [api]);
  const openLink = useCallback(
    (link: string) => {
      void api.openLink(link).catch((error: unknown) => {
        setState({ status: 'error', code: toCaptureErrorCode(error) });
      });
    },
    [api],
  );
  const openSettings = useCallback(() => void api.openScreenRecordingSettings(), [api]);

  return { state, start, dismiss, copy, openLink, openSettings };
}
