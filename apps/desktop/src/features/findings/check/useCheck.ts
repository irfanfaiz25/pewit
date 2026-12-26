import { useCallback, useState } from 'react';
import { toCaptureErrorCode } from '@/lib/ipc/capture';
import { toUiError, type UiError } from '@/lib/ipc/data';
import type { Finding, FindingsApi } from '@/lib/ipc/findings';

/** What became of a finding in this check. */
export type Outcome = 'done' | 'returned' | 'skipped' | 'gone';

/** What stands under the finding when something did not work. */
export type CheckProblem = UiError | 'permission' | 'picture';

interface Session {
  spaceId: string;
  /** The findings as they were when it began, in the order they are gone through. */
  items: readonly Finding[];
  outcomes: readonly Outcome[];
  /** Whether a finding was returned with a new picture, which a link does not have yet. */
  pictures: boolean;
}

/** What the person is doing with the finding on show. */
interface Draft {
  /** The note is being written; without one, the choice is still open. */
  note: string | null;
  /** How it looks now, as a `data:` address. */
  retaken: string | null;
}

const EMPTY: Draft = { note: null, retaken: null };

export interface CheckStep {
  finding: Finding;
  /** Its place, from 1, and how many there are. */
  at: number;
  of: number;
  /** It is not ready any more: a developer took it back, or it was changed or deleted elsewhere. */
  gone: boolean;
}

export interface Check {
  /** The finding on show, or none: then it is over (`summary`) or was not started. */
  step: CheckStep | null;
  summary: { counts: Record<Outcome, number>; pictures: boolean } | null;
  note: string | null;
  retaken: string | null;
  busy: boolean;
  problem: CheckProblem | null;
  start: (findings: readonly Finding[]) => void;
  /** Closes it. What was answered is saved already; the rest stays ready to check. */
  stop: () => void;
  close: () => void;
  skip: () => void;
  /** Opens (a text) or closes (`null`) the field for what is still wrong. */
  setNote: (note: string | null) => void;
  giveBack: () => void;
  retake: () => void;
  /** Keeps the picture it had. */
  dropRetaken: () => void;
}

/**
 * Going through what is ready to check, one by one (D-164). Every answer is saved at once, so leaving halfway loses nothing.
 * It lives with the panel's session and not with the view: the panel folds away while a picture is taken.
 */
export function useCheck(
  api: Pick<FindingsApi, 'act' | 'giveBack' | 'retake'>,
  spaceId: string | null,
  /** The findings of the Space as they are now; `null` until they are read. */
  live: readonly Finding[] | null,
): Check {
  const [session, setSession] = useState<Session | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CheckProblem | null>(null);
  // Another Space is on show: its findings are not these.
  const here = session && session.spaceId === spaceId ? session : null;
  const index = here?.outcomes.length ?? 0;
  const kept = here?.items[index];
  const now = kept && live?.find((finding) => finding.id === kept.id);
  const step: CheckStep | null =
    here && kept
      ? {
          finding: now ?? kept,
          at: index + 1,
          of: here.items.length,
          // Not while our own answer is on its way: the list may hear of it first.
          gone: !busy && live !== null && now?.state !== 'fixed',
        }
      : null;

  const clean = () => {
    setDraft(EMPTY);
    setProblem(null);
  };
  /** Goes on to the next one. */
  const settle = useCallback((id: string, outcome: Outcome, picture = false) => {
    setSession((before) =>
      // Not twice for one finding, whatever was clicked.
      before && before.items[before.outcomes.length]?.id === id
        ? {
            ...before,
            outcomes: [...before.outcomes, outcome],
            pictures: before.pictures || picture,
          }
        : before,
    );
    clean();
  }, []);

  /** Saves an answer; what went wrong is said, and the finding stays on show. */
  const answer = async (outcome: 'done' | 'returned', work: Promise<unknown>, picture = false) => {
    if (!step) return;
    setBusy(true);
    setProblem(null);
    try {
      await work;
      settle(step.finding.id, outcome, picture);
    } catch (failure) {
      setProblem(toUiError(failure));
    } finally {
      setBusy(false);
    }
  };

  const id = step?.finding.id;
  const { note, retaken } = draft;
  const count = (outcome: Outcome) => here?.outcomes.filter((one) => one === outcome).length ?? 0;
  return {
    step,
    summary:
      here && !kept
        ? {
            counts: {
              done: count('done'),
              returned: count('returned'),
              skipped: count('skipped'),
              gone: count('gone'),
            },
            pictures: here.pictures,
          }
        : null,
    note,
    retaken,
    busy,
    problem,
    start: useCallback(
      (findings) => {
        if (!spaceId || findings.length === 0) return;
        setSession({ spaceId, items: [...findings], outcomes: [], pictures: false });
        clean();
      },
      [spaceId],
    ),
    stop: useCallback(() => {
      setSession(null);
      clean();
    }, []),
    close: () => {
      if (id && !busy) void answer('done', api.act(id, { do: 'close' }));
    },
    skip: () => {
      if (id && !busy) settle(id, step.gone ? 'gone' : 'skipped');
    },
    setNote: (next) => setDraft((before) => ({ ...before, note: next })),
    giveBack: () => {
      if (!id || busy) return;
      void answer('returned', api.giveBack(id, note ?? '', retaken !== null), retaken !== null);
    },
    retake: () => {
      if (!id || busy) return;
      setBusy(true);
      setProblem(null);
      api
        .retake(id)
        .then(
          (picture) => setDraft((before) => ({ ...before, retaken: picture })),
          (failure: unknown) => {
            const code = toCaptureErrorCode(failure);
            if (code === 'cancelled') return;
            setProblem(code === 'permission_denied' ? 'permission' : 'picture');
          },
        )
        .finally(() => setBusy(false));
    },
    dropRetaken: () => setDraft((before) => ({ ...before, retaken: null })),
  };
}
