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

export interface CaptureController {
  state: CaptureState;
  /**
   * Resolves with the final status; "idle" means the user cancelled the selection, and
   * "running" that a capture was already in progress (nothing was started).
   */
  start: () => Promise<CaptureState['status']>;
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
    if (running.current) return 'running' as const;
    running.current = true;
    setState({ status: 'running' });
    try {
      const outcome = await api.captureText();
      setState({ status: 'done', outcome });
      return 'done' as const;
    } catch (error) {
      const code = toCaptureErrorCode(error);
      if (code === 'cancelled') {
        setState({ status: 'idle' });
        return 'idle' as const;
      }
      setState({ status: 'error', code });
      return 'error' as const;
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
