import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataApi } from '@/lib/ipc/data';
import type { NowApi, NowList } from '@/lib/ipc/now';

/**
 * Rows the notch reads (D-132). The lapwing and the island messages need every agent, not only the first few that
 * fit on Home: a working agent ranks below four finished ones, so a short list hid it. Home cuts the list itself.
 */
export const NOW_LIMIT = 50;

const EMPTY: NowList = { rows: [], more: 0, urgent: 0 };

export interface Now {
  list: NowList;
  /** The first read has not finished yet. */
  loading: boolean;
  /** The read failed; the last good list stays on show. */
  failed: boolean;
  reload: () => void;
}

/**
 * The Now list (D-100). It reads again whenever something changes (`items:changed`) and whenever
 * `active` turns on (the panel opened on Home), so a request or a reminder that came while the panel
 * was closed is there when it opens. A read that is overtaken by a newer one is dropped.
 */
export function useNow(
  api: NowApi,
  data: Pick<DataApi, 'onChanged'>,
  active: boolean,
  limit: number = NOW_LIMIT,
  /** Read again this often (ms): a reminder enters the hour with no event, and a request may come unannounced. */
  pollMs?: number,
): Now {
  const [list, setList] = useState<NowList>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const ticket = useRef(0);

  const reload = useCallback(() => {
    const mine = ++ticket.current;
    api
      .list(limit)
      .then((next) => {
        if (mine !== ticket.current) return;
        setList(next);
        setFailed(false);
      })
      .catch(() => {
        if (mine === ticket.current) setFailed(true);
      })
      .finally(() => {
        if (mine === ticket.current) setLoading(false);
      });
  }, [api, limit]);

  useEffect(() => {
    if (active) reload();
  }, [active, reload]);

  useEffect(() => {
    if (!active || !pollMs) return;
    const timer = setInterval(reload, pollMs);
    return () => clearInterval(timer);
  }, [active, pollMs, reload]);

  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void data
      .onChanged(() => reload())
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      });
    return () => {
      gone = true;
      off?.();
    };
  }, [data, reload]);

  return { list, loading, failed, reload };
}
