import { useEffect } from 'react';
import type { DataApi } from '@/lib/ipc/data';

/** Events that arrive together (several windows, several changes) cause one reload. */
const RELOAD_DEBOUNCE_MS = 30;

/** Calls `reload` whenever anything changes in the data, in this window or another. */
export function useReloadOnChange(api: DataApi, reload: () => void): void {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void api
      .onChanged(() => {
        clearTimeout(timer);
        timer = setTimeout(reload, RELOAD_DEBOUNCE_MS);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      clearTimeout(timer);
      unlisten?.();
    };
  }, [api, reload]);
}
