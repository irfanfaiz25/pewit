import { useCallback, useState } from 'react';
import { toCaptureErrorCode } from '@/lib/ipc/capture';
import { toUiError, type UiError } from '@/lib/ipc/data';
import type { Finding, FindingPicture, FindingsApi, ZoomPicture } from '@/lib/ipc/findings';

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
  /** The picture that is looked at; the first one until another is chosen. */
  shown: string | null;
  /** How its pictures look now. */
  retaken: readonly Retaken[];
}

interface Retaken {
  /** The picture it is a new look of; `null` for a finding that has none. */
  of: string | null;
  /** As a `data:` address. */
  src: string;
}

/** One picture to look at closely: as it was found, or as it looks now. */
interface Look {
  of: string | null;
  now: boolean;
  look: ZoomPicture['look'];
}

const EMPTY: Draft = { note: null, shown: null, retaken: [] };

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
  /** The picture on show, and its place from 0; none when the finding has none. */
  picture: FindingPicture | null;
  pictureAt: number;
  showPicture: (id: string) => void;
  /** Looks closely at them, then and now, from the one on show. `name` says which one it is, from 1. */
  zoom: (now: boolean, name: (at: number, now: boolean) => string) => void;
  /** They are looked at, in a window over this one. */
  zooming: boolean;
  /** How the picture on show looks now. */
  retaken: string | null;
  /** Whether this picture has a new look. */
  isRetaken: (id: string) => boolean;
  /** Whether any has one. */
  anyRetaken: boolean;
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
  /** Takes the picture on show again. */
  retake: () => void;
  /** The picture on show keeps the look it had. */
  dropRetaken: () => void;
}

/**
 * Going through what is ready to check, one by one (D-164). Every answer is saved at once, so leaving halfway loses nothing.
 * It lives with the panel's session and not with the view: the panel folds away while a picture is taken.
 */
export function useCheck(
  api: Pick<FindingsApi, 'act' | 'giveBack' | 'retake' | 'zoom'>,
  spaceId: string | null,
  /** The findings of the Space as they are now; `null` until they are read. */
  live: readonly Finding[] | null,
): Check {
  const [session, setSession] = useState<Session | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CheckProblem | null>(null);
  const [zooming, setZooming] = useState(false);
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
  const { note } = draft;
  const pictures = step?.finding.pictures ?? [];
  const pictureAt = Math.max(
    0,
    pictures.findIndex((one) => one.id === draft.shown),
  );
  const picture = pictures[pictureAt] ?? null;
  const place = picture?.id ?? null;
  // One that was removed on its card meanwhile takes its new look with it.
  const retaken = draft.retaken.filter(({ of }) =>
    of === null ? pictures.length === 0 : pictures.some((one) => one.id === of),
  );
  const without = (before: Draft, of: string | null) =>
    before.retaken.filter((one) => one.of !== of);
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
    picture,
    pictureAt,
    showPicture: (shown) => setDraft((before) => ({ ...before, shown })),
    zoom: (fromNow, name) => {
      if (!step || zooming) return;
      const looks = (pictures.length > 0 ? pictures.map((one) => one.id) : [null]).flatMap(
        (of, index) => {
          const then = of === null ? [] : [{ of, now: false, look: { kind: 'stored', id: of } }];
          const now = retaken.some((one) => one.of === of)
            ? [{ of, now: true, look: { kind: 'now', id: of } }]
            : [];
          return ([...then, ...now] as Look[]).map((one) => ({
            ...one,
            name: name(index + 1, one.now),
          }));
        },
      );
      const start = looks.findIndex((one) => one.of === place && one.now === fromNow);
      if (start < 0) return;
      setZooming(true);
      api
        .zoom(
          step.finding.id,
          step.finding.title,
          looks.map(({ name: called, look }) => ({ name: called, look })),
          start,
        )
        .then(
          (closed) => {
            // The one that was looked at last stays on show.
            const last = looks[closed.at]?.of ?? null;
            if (last !== null) setDraft((before) => ({ ...before, shown: last }));
          },
          (failure: unknown) => setProblem(toUiError(failure)),
        )
        .finally(() => setZooming(false));
    },
    zooming,
    retaken: retaken.find((one) => one.of === place)?.src ?? null,
    isRetaken: (of) => retaken.some((one) => one.of === of),
    anyRetaken: retaken.length > 0,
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
      void answer(
        'returned',
        api.giveBack(
          id,
          note ?? '',
          retaken.map((one) => one.of),
        ),
        retaken.length > 0,
      );
    },
    retake: () => {
      if (!id || busy) return;
      setBusy(true);
      setProblem(null);
      api
        .retake(id, place)
        .then(
          (src) =>
            setDraft((before) => ({
              ...before,
              retaken: [...without(before, place), { of: place, src }],
            })),
          (failure: unknown) => {
            const code = toCaptureErrorCode(failure);
            if (code === 'cancelled') return;
            setProblem(code === 'permission_denied' ? 'permission' : 'picture');
          },
        )
        .finally(() => setBusy(false));
    },
    dropRetaken: () => setDraft((before) => ({ ...before, retaken: without(before, place) })),
  };
}
