import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import { toUiError, type UiError } from '@/lib/ipc/data';
import type {
  Finding,
  FindingAction,
  FindingsApi,
  Project,
  TestingSession,
} from '@/lib/ipc/findings';
import { useCheck, type Check } from './check/useCheck';
import { useTesting, type Testing } from './testing/useTesting';
import type { Filter } from './groups';

/** Events that arrive together cause one reload. */
const RELOAD_AFTER_MS = 30;
/** Pictures taken at once from files, a drop or the clipboard. */
export const MAX_FILES = 20;

export interface FindingsState {
  /** Whether there is any finding in any Space, or testing: the tab shows from the first one on. */
  any: boolean;
  findings: Finding[];
  /** The projects of this Space. */
  projects: Project[];
  /** Those of every Space. */
  allProjects: Project[];
  /** The findings of any Space, read now. */
  listOf: (spaceId: string) => Promise<Finding[]>;
  testing: Testing;
  loading: boolean;
  /** Which of them the list shows. */
  filter: Filter;
  setFilter: (filter: Filter) => void;
  /** The finding a message led to, marked in the list for a moment (D-194). */
  spot: string | null;
  setSpot: (id: string | null) => void;
  /** Going through what is ready to check, one by one. */
  check: Check;
  /** Still wrong, all of them. */
  returnAll: (findings: readonly Finding[]) => void;
  /** The person looks at them now. */
  look: () => void;
  error: UiError | null;
  /** The finding that was just deleted and can still be brought back. */
  lastDeleted: Finding | null;
  undoDelete: () => void;
  remove: (finding: Finding) => void;
  act: (finding: Finding, action: FindingAction) => void;
  setUrgent: (finding: Finding, urgent: boolean) => void;
  /** Replies to what a developer wrote. Resolves with whether it was stored. */
  reply: (finding: Finding, text: string) => Promise<boolean>;
  open: (finding: Finding) => void;
  /** Takes a picture of a part of the screen for a new finding. */
  capture: () => void;
  /** Records a part of the screen for a new finding. */
  record: () => void;
  /** A new finding without a picture. */
  write: () => void;
  /** Makes a draft of each picture; the card of a single one opens. */
  addPictures: (files: readonly Blob[]) => Promise<void>;
  /** The small copy of a picture, by its id. */
  thumb: (pictureId: string) => Promise<string>;
  /** The picture with its marks and covers, in full. */
  picture: (pictureId: string) => Promise<string>;
  renameProject: (project: Project, name: string) => Promise<boolean>;
  removeProject: (project: Project) => void;
  copy: (text: string) => Promise<boolean>;
  /** Copies a text with a live link under it. */
  copyWithLink: (shareId: string, text: string) => Promise<boolean>;
  /** Opens the page a finding was seen on. */
  openPage: (finding: Finding) => void;
  /** System Settings, where macOS allows Pewit to take pictures. */
  openPermission: () => void;
}

/**
 * The findings of one Space and the actions on them. The list is read only while its tab is shown (`active`); whether there
 * is any finding at all is known always, for the tab itself.
 */
export function useFindings(
  api: FindingsApi,
  spaceId: string | null,
  active: boolean,
): FindingsState {
  const [any, setAny] = useState(false);
  const [list, setList] = useState<{
    spaceId: string;
    findings: Finding[];
    projects: Project[];
  } | null>(null);
  const [session, setSession] = useState<TestingSession | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [spot, setSpot] = useState<string | null>(null);
  const undo = useUndoOffer<Finding>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    // Without an answer the tab stays as it was.
    api.any().then(
      (some) => mine === request.current && setAny(some),
      () => undefined,
    );
    if (!active || !spaceId) return;
    try {
      const [findings, projects, testing] = await Promise.all([
        api.list(spaceId),
        api.projects(),
        // The list matters more than what is said about testing.
        api.testing().catch(() => null),
      ]);
      if (mine !== request.current) return; // a newer load is on its way
      setList({ spaceId, findings, projects });
      setSession(testing);
    } catch (failure) {
      if (mine === request.current) setError(toUiError(failure));
    }
  }, [api, spaceId, active]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    let timer = setTimeout(() => void load(), 0);
    let off: (() => void) | undefined;
    let gone = false;
    api
      .onChanged((change) => {
        // A testing session goes with its Space.
        if (!['finding', 'project', 'space'].includes(change.entity)) return;
        clearTimeout(timer);
        timer = setTimeout(() => void load(), RELOAD_AFTER_MS);
      })
      .then(
        (stop) => {
          if (gone) stop();
          else off = stop;
        },
        () => undefined,
      );
    return () => {
      gone = true;
      clearTimeout(timer);
      off?.();
    };
  }, [api, load]);

  /** Runs an action; what went wrong is said under the list. */
  const run = useCallback(async (work: Promise<unknown>) => {
    try {
      await work;
      setError(null);
      return true;
    } catch (failure) {
      setError(toUiError(failure));
      return false;
    }
  }, []);

  const remove = useCallback(
    (finding: Finding) => {
      void run(api.remove(finding.id)).then((done) => done && undo.offer(finding));
    },
    [api, run, undo],
  );
  const undoDelete = useCallback(() => {
    if (!undo.offered) return;
    void run(api.restore(undo.offered.id));
    undo.clear();
  }, [api, run, undo]);

  const addPictures = useCallback(
    async (files: readonly Blob[]) => {
      const drafts: Finding[] = [];
      let failure: UiError | null = null;
      // One after the other: each is decoded and drawn, and a phone's pictures are large.
      for (const file of files.slice(0, MAX_FILES)) {
        try {
          drafts.push(await api.addPicture(file));
        } catch (reason) {
          failure = toUiError(reason);
        }
      }
      const [only] = drafts;
      if (only && files.length === 1) await run(api.openCard(only.id));
      if (failure || files.length > MAX_FILES) {
        setError(failure ?? { code: 'invalid', field: 'picture', reason: 'too_many' });
      }
    },
    [api, run],
  );

  const here = list && list.spaceId === spaceId ? list : null;
  const testing = useTesting(api, session, setSession, run);
  const check = useCheck(api, spaceId, here?.findings ?? null);
  return {
    any: any || testing.choosing,
    findings: here?.findings ?? [],
    projects: useMemo(
      () => (here?.projects ?? []).filter((project) => project.spaceId === spaceId),
      [here, spaceId],
    ),
    allProjects: list?.projects ?? [],
    listOf: api.list,
    testing,
    loading: here === null,
    filter,
    setFilter,
    spot,
    setSpot,
    check,
    returnAll: useCallback(
      (findings) =>
        void run(
          api.actAll(
            findings.map((finding) => finding.id),
            { do: 'return', note: '' },
          ),
        ),
      [api, run],
    ),
    look: useCallback(() => void api.look().catch(() => undefined), [api]),
    error,
    lastDeleted: undo.offered,
    undoDelete,
    remove,
    act: useCallback((finding, action) => void run(api.act(finding.id, action)), [api, run]),
    setUrgent: useCallback(
      (finding, urgent) => void run(api.setUrgent(finding.id, urgent)),
      [api, run],
    ),
    reply: useCallback((finding, text) => run(api.reply(finding.id, text)), [api, run]),
    open: useCallback((finding) => void run(api.openCard(finding.id)), [api, run]),
    capture: useCallback(() => void run(api.capture()), [api, run]),
    record: useCallback(() => void run(api.record()), [api, run]),
    write: useCallback(() => void run(api.openCard()), [api, run]),
    addPictures,
    thumb: useCallback((pictureId) => api.picture(pictureId, 'thumb'), [api]),
    picture: useCallback((pictureId) => api.picture(pictureId, 'shared'), [api]),
    openPermission: useCallback(() => void run(api.openPermission()), [api, run]),
    renameProject: useCallback(
      (project, name) => run(api.renameProject(project.id, name)),
      [api, run],
    ),
    removeProject: useCallback((project) => void run(api.removeProject(project.id)), [api, run]),
    copy: useCallback((text) => api.copy(text).catch(() => false), [api]),
    copyWithLink: useCallback(
      (shareId, text) => api.copyWithLink(shareId, text).catch(() => false),
      [api],
    ),
    openPage: useCallback(
      (finding) => {
        api.openPage(finding.address).catch((failure: unknown) => setError(toUiError(failure)));
      },
      [api],
    ),
  };
}
