import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Space, UiError } from '@/lib/ipc/data';
import { toCaptureErrorCode } from '@/lib/ipc/capture';
import { toUiError } from '@/lib/ipc/data';
import type {
  BrowserPage,
  Cut,
  Finding,
  FindingCardApi,
  FindingInput,
  FindingKind,
  Mark,
  Project,
  Recording,
  StillShown,
  TestingSession,
} from '@/lib/ipc/findings';
import type { ShotProblem } from '../page';
import { isWhole } from '../recording/cut';
import { usePicture } from '../usePicture';
import { changed, redone, stepped, undone } from './marks';
import {
  MAX_PICTURES,
  NO_PICTURES,
  broughtBack,
  coversOnly,
  hasCover,
  movedTo,
  picturesToKeep,
  picturesToSave,
  recordedOf,
  show,
  startPictures,
  withMarks,
  withStored,
  without,
  type CardPicture,
  type Pictures,
} from './pictures';

/** A draft is kept this long after the last change, so typing does not draw the picture again for each letter. */
export const KEEP_AFTER_MS = 800;

interface Form {
  spaceId: string;
  projectId: string | null;
  kind: FindingKind;
  urgent: boolean;
  title: string;
  expected: string;
  address: string;
  pageTitle: string;
  system: string;
}

/** Why a picture was not added. */
export type PictureProblem = ShotProblem | 'full';

/** The recording of the picture on show (D-214). */
export interface CardRecording {
  /** `null` when that picture has none. */
  of: Recording | null;
  /** Whether the finding has one, whatever is on show. */
  any: boolean;
  /** It is looked at, in the place of its first picture. */
  reviewing: boolean;
  review: () => void;
  /** Back to its first picture, to draw on it. What was cut is cut now, because that may be another picture. */
  toPicture: () => Promise<void>;
  /** What stays of it once the card is saved; `null` for all of it. */
  cut: Cut | null;
  setCut: (cut: Cut) => void;
  /** Its file, by its version. */
  load: (version: string) => Promise<Blob>;
  /** Records the screen. What comes takes the place of a recording that is there. */
  take: () => Promise<void>;
  /** Removes it for good, at once; its first picture stays. */
  remove: () => Promise<void>;
}

export interface FindingCard {
  phase: 'loading' | 'ready' | 'gone';
  finding: Finding | null;
  form: Form;
  edit: (fields: Partial<Omit<Form, 'spaceId' | 'projectId'>>) => void;
  /** Fills in what a browser said, unless the person wrote an address meanwhile. */
  fillPage: (page: BrowserPage) => void;
  /** Its pictures in their order, each with its own marks. */
  pictures: readonly CardPicture[];
  /** The one on show, and its place from 0. */
  picture: CardPicture | null;
  at: number;
  /** The one on show as a `data:` address: `undefined` while it loads, `null` when its file is gone. */
  src: string | null | undefined;
  /** Looks closely at the pictures as they are now, and draws on them there, from the one on show. `name` says which one of them it is. */
  zoom: (name: (at: number, count: number) => string) => void;
  /** The small copy of a picture. */
  thumb: (pictureId: string) => Promise<string>;
  showPicture: (id: string) => void;
  movePicture: (id: string, to: number) => void;
  removePicture: (id: string) => void;
  /** The place, from 1, of the picture that was just removed and can be brought back. */
  removedAt: number | null;
  bringBack: () => void;
  /** Another one from the screen. Resolves when the card is back. */
  takePicture: () => Promise<void>;
  /** Others from files, a drop or the clipboard. */
  addPictures: (files: readonly Blob[]) => Promise<void>;
  /** One is on its way, or the recording is being cut or removed. */
  adding: boolean;
  recording: CardRecording;
  problem: PictureProblem | null;
  marks: Mark[];
  setMarks: (marks: Mark[]) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  spaces: Space[];
  projects: Project[];
  /** The testing session when the card opened. */
  testing: TestingSession | null;
  choose: (spaceId: string, projectId: string | null) => void;
  /** Makes (or finds) the project of this name in the Space, and chooses it. */
  createProject: (spaceId: string, name: string) => Promise<boolean>;
  /** Replies to what a developer wrote, at once and whatever becomes of the rest. Resolves with whether it was stored. */
  reply: (text: string) => Promise<boolean>;
  saving: boolean;
  error: UiError | null;
  /** Saves and closes. Stays open and says why when it cannot. */
  save: () => Promise<void>;
  /** Saved, but a link still shows what was covered or removed just now: update it, or leave it for later. */
  uncovered: StillShown | null;
  updateLinks: () => Promise<void>;
  /** Closes without saving: a draft with anything in it stays one, an empty one goes. */
  leave: () => Promise<void>;
}

const NO_MARKS: Mark[] = [];
const EMPTY: Form = {
  spaceId: '',
  projectId: null,
  kind: 'issue',
  urgent: false,
  title: '',
  expected: '',
  address: '',
  pageTitle: '',
  system: '',
};

const formOf = (finding: Finding): Form => ({
  spaceId: finding.spaceId,
  projectId: finding.projectId,
  kind: finding.kind,
  urgent: finding.urgent,
  title: finding.title,
  expected: finding.expected,
  address: finding.address,
  pageTitle: finding.pageTitle,
  system: finding.system,
});

/** The card of one finding (D-155): its form and pictures, kept as a draft while the person writes. */
export function useFindingCard(
  api: FindingCardApi,
  id: string,
  /** What the notch says after a new finding was saved. */
  savedWords: (title: string, project: string | null) => { title: string; detail: string },
): FindingCard {
  const [phase, setPhase] = useState<FindingCard['phase']>('loading');
  const [finding, setFinding] = useState<Finding | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [pictures, setPictures] = useState<Pictures>(NO_PICTURES);
  const [reviewing, setReviewing] = useState(false);
  /** Where the ends were moved to, of which recording. */
  const [ends, setEnds] = useState<{ version: string; cut: Cut } | null>(null);
  /** A link may still play what was recorded, cut or removed here. */
  const recordingChanged = useRef(false);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<PictureProblem | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [testing, setTesting] = useState<TestingSession | null>(null);
  const [saving, setSaving] = useState(false);
  /** What was saved while a link still showed what it covers; an edit after that has to be saved first. */
  const [behind, setBehind] = useState<{ input: string; still: StillShown } | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  /** Saves run one after the other, so an older draft never lands on top of what was saved. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const closing = useRef(false);
  /** What is on the disk now, to see whether there is anything to keep. */
  const kept = useRef('');
  /** The address Pewit filled in by itself: alone it is no reason to keep a draft. */
  const noted = useRef('');

  /** A picture was added here, so an otherwise empty draft is worth keeping. */
  const added = useRef(false);

  const input = useMemo<FindingInput>(
    () => ({ ...form, pictures: picturesToSave(pictures), draft: true }),
    [form, pictures],
  );
  /** What a draft keeps meanwhile. */
  const draft = useMemo<FindingInput>(
    () => ({ ...form, pictures: picturesToKeep(pictures), draft: true }),
    [form, pictures],
  );
  const uncovered = behind !== null && behind.input === JSON.stringify(input) ? behind.still : null;
  /** What is on the card now, for what runs later. */
  const now = useRef({ input, pictures, adding, ends });
  useEffect(() => {
    now.current = { input, pictures, adding, ends };
  }, [input, pictures, adding, ends]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const loaded = await api.get(id);
        if (gone) return;
        const start = formOf(loaded);
        const stored = startPictures(loaded.pictures);
        kept.current = JSON.stringify({
          ...start,
          pictures: picturesToSave(stored),
          draft: true,
        } satisfies FindingInput);
        noted.current = loaded.address;
        setFinding(loaded);
        setForm(start);
        setPictures(stored);
        // One that was just recorded is looked at first.
        setReviewing(
          loaded.state === 'draft' &&
            loaded.pictures[0]?.recording != null &&
            loaded.pictures[0].marks.length === 0,
        );
        setPhase('ready');
      } catch {
        if (!gone) setPhase('gone');
      }
    })();
    // The names of Spaces and projects can come a moment later; the sentence does not wait for them.
    void Promise.all([api.spaces(), api.projects()])
      .then(([allSpaces, allProjects]) => {
        if (gone) return;
        setSpaces(allSpaces);
        setProjects(allProjects);
      })
      .catch((failure: unknown) => !gone && setError(toUiError(failure)));
    // Without it the card says the project, as it always does.
    api.testing().then(
      (session) => !gone && setTesting(session),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [api, id]);

  const picture = pictures.list.find((one) => one.id === pictures.shown) ?? null;
  // Only the one on show is held in full: a picture of a large screen takes many megabytes.
  const src = usePicture(
    useCallback((pictureId: string) => api.picture(pictureId, 'plain'), [api]),
    picture?.id,
    picture?.original,
  );

  const isDraft = finding?.state === 'draft';

  /** Writes the form after whatever is being written. */
  const write = useCallback(
    (next: FindingInput) => {
      const work = queue.current
        .catch(() => undefined)
        .then(async () => {
          const saved = await api.save(id, next);
          kept.current = JSON.stringify(next);
          return saved;
        });
      queue.current = work;
      return work;
    },
    [api, id],
  );

  useEffect(() => {
    // Not while a picture is on its way: this list does not have it, and would remove it again.
    if (!isDraft || phase !== 'ready' || adding || JSON.stringify(draft) === kept.current) return;
    const timer = setTimeout(() => {
      if (closing.current || now.current.adding) return;
      write(draft).then(
        (saved) => {
          setFinding(saved);
          setError(null);
        },
        (failure: unknown) => setError(toUiError(failure)),
      );
    }, KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, isDraft, phase, adding, write]);

  /** Cuts the recording where its ends were moved to. Resolves with the pictures after that, or `null` when nothing was cut. */
  const cutNow = useCallback(async () => {
    const { ends, pictures } = now.current;
    const recording = recordedOf(pictures.list)?.recording;
    if (!ends || recording?.version !== ends.version || isWhole(ends.cut, recording.ms)) {
      return null;
    }
    // A draft that is being written names the picture from before.
    await queue.current.catch(() => undefined);
    const stored = await api.cutRecording(id, ends.version, ends.cut);
    recordingChanged.current = true;
    setFinding(stored);
    setPictures((current) => withStored(current, stored.pictures));
    setEnds(null);
    // Something may have been drawn on another picture meanwhile.
    return withStored(now.current.pictures, stored.pictures);
  }, [api, id]);

  const save = useCallback(async () => {
    if (closing.current || phase !== 'ready' || now.current.adding) return;
    closing.current = true;
    setSaving(true);
    try {
      // Without a sentence it is not saved, and a cut cannot be undone: what else may stop a new finding shows first.
      const { input, ends } = now.current;
      if (isDraft && ends && input.title.trim()) await write(input);
      const latest = input.title.trim() ? await cutNow() : null;
      const next = {
        ...now.current.input,
        ...(latest && { pictures: picturesToSave(latest) }),
        draft: false,
      };
      const saved = await write(next);
      // Not worth holding the card for when it cannot be told: the tab says it too.
      const hidden =
        recordingChanged.current ||
        now.current.pictures.gone.length > 0 ||
        next.pictures.some((one) => hasCover(one.marks));
      const still = hidden ? await api.uncovered(id).catch(() => null) : null;
      if (still && (still.uncovered.length > 0 || still.removed || still.recording)) {
        // It stays open as what it is now, no longer a draft that keeps itself.
        closing.current = false;
        setFinding(saved);
        // Saved for good, so there is nothing to bring back.
        setPictures((all) => ({ ...all, removed: null }));
        setBehind({ input: JSON.stringify({ ...next, draft: true }), still });
        return;
      }
      const project = projects.find((one) => one.id === saved.projectId)?.name ?? null;
      await api.close(id, isDraft ? savedWords(saved.title, project) : undefined);
    } catch (failure) {
      closing.current = false;
      setError(toUiError(failure));
    } finally {
      setSaving(false);
    }
  }, [api, id, isDraft, phase, projects, savedWords, write, cutNow]);

  const updateLinks = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    setSaving(true);
    try {
      await api.updateLinks(id);
      await api.close(id);
    } catch (failure) {
      closing.current = false;
      setError(toUiError(failure));
    } finally {
      setSaving(false);
    }
  }, [api, id]);

  const leave = useCallback(async () => {
    if (closing.current || now.current.adding) return;
    closing.current = true;
    const last = now.current.input;
    try {
      if (isDraft) {
        const written =
          last.title.trim() ||
          last.expected.trim() ||
          last.pictures.length > 1 ||
          (added.current && last.pictures.length > 0) ||
          last.pictures.some((one) => one.marks.length > 0) ||
          // It costs more to make again than a picture.
          recordedOf(now.current.pictures.list) !== null ||
          (last.address.trim() && last.address !== noted.current);
        if (!written) {
          await queue.current.catch(() => undefined);
          await api.discard(id);
        } else if (JSON.stringify(last) !== kept.current) {
          await write(last);
        }
      }
      // What was recorded or removed here is stored already, and a link may still play what was there before.
      if (!isDraft && recordingChanged.current && behind === null) {
        const still = await api.uncovered(id).catch(() => null);
        if (still?.recording) {
          closing.current = false;
          setBehind({ input: JSON.stringify(last), still });
          return;
        }
      }
      await api.close(id);
    } catch (failure) {
      // Nothing written is thrown away: the card stays and says why.
      closing.current = false;
      setError(toUiError(failure));
    }
  }, [api, id, isDraft, write, behind]);

  /**
   * Adds pictures one after the other. Each is stored at once; what is on the card is not saved with it. A draft that is
   * being written goes first, so it cannot land after the picture and remove it.
   */
  const add = useCallback(
    async (each: readonly ((removed: readonly string[]) => Promise<Finding>)[]) => {
      if (closing.current || now.current.adding) return;
      now.current.adding = true;
      setAdding(true);
      setProblem(null);
      let { pictures: latest } = now.current;
      try {
        await queue.current.catch(() => undefined);
        for (const one of each) {
          const stored = await one(latest.gone);
          latest = withStored(latest, stored.pictures);
          added.current = true;
          setFinding(stored);
          setPictures((all) => withStored(all, stored.pictures));
        }
      } finally {
        setAdding(false);
      }
    },
    [],
  );

  const takePicture = useCallback(async () => {
    try {
      await add([(removed) => api.takePicture(id, removed)]);
    } catch (failure) {
      const code = toCaptureErrorCode(failure);
      if (code !== 'cancelled') {
        setProblem(code === 'permission_denied' ? 'permission' : 'picture');
      }
    }
  }, [add, api, id]);

  const takeRecording = useCallback(async () => {
    try {
      const before = recordedOf(now.current.pictures.list)?.id;
      await add([(removed) => api.takeRecording(id, removed)]);
      if (before !== undefined) setPictures((all) => coversOnly(all, before));
      recordingChanged.current = true;
      setReviewing(true);
    } catch (failure) {
      const code = toCaptureErrorCode(failure);
      if (code !== 'cancelled') {
        setProblem(code === 'permission_denied' ? 'permission' : 'recording');
      }
    }
  }, [add, api, id]);

  const removeRecording = useCallback(async () => {
    const version = recordedOf(now.current.pictures.list)?.recording?.version;
    if (version === undefined) return;
    try {
      await add([() => api.removeRecording(id, version)]);
      recordingChanged.current = true;
      setError(null);
    } catch (failure) {
      setError(toUiError(failure));
    }
  }, [add, api, id]);

  const toPicture = useCallback(async () => {
    if (closing.current || now.current.adding) return;
    now.current.adding = true;
    setAdding(true);
    try {
      await cutNow();
      setReviewing(false);
      setError(null);
    } catch (failure) {
      setError(toUiError(failure));
    } finally {
      setAdding(false);
    }
  }, [cutNow]);

  const addPictures = useCallback(
    async (files: readonly Blob[]) => {
      const room = MAX_PICTURES - now.current.pictures.list.length;
      try {
        await add(
          files.slice(0, room).map((file) => (removed) => api.addPicture(id, file, removed)),
        );
        if (files.length > room) setProblem('full');
      } catch (failure) {
        const error = toUiError(failure);
        if (error.code === 'invalid' && error.reason === 'too_many') setProblem('full');
        else setError(error);
      }
    },
    [add, api, id],
  );

  const reply = useCallback(
    async (text: string) => {
      try {
        setFinding(await api.reply(id, text));
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, id],
  );

  const looking = useRef(false);
  const zoom = useCallback(
    (name: (at: number, count: number) => string) => {
      const { input: shown, pictures: all } = now.current;
      const at = all.list.findIndex((one) => one.id === all.shown);
      if (looking.current || at < 0) return;
      looking.current = true;
      const pictures = all.list.map(
        ({ width, height, history: { past, now: marks, next }, ...one }, index) => ({
          name: name(index + 1, all.list.length),
          look: {
            kind: 'drawing' as const,
            picture: { id: one.id, original: one.original, marks },
            ...{ width, height, past, next },
          },
        }),
      );
      api
        .zoom(id, shown.title, pictures, at, (drawn) =>
          setPictures((current) =>
            withMarks(current, (history) => stepped(history, drawn.step), drawn.id),
          ),
        )
        .then(
          (closed) => {
            // The one that was looked at last stays on show.
            const last = all.list[closed.at];
            if (last) setPictures((current) => show(current, last.id));
          },
          (failure: unknown) => setError(toUiError(failure)),
        )
        .finally(() => (looking.current = false));
    },
    [api, id],
  );

  const fillPage = useCallback((page: BrowserPage) => {
    noted.current = page.address;
    setForm((current) =>
      current.address
        ? current
        : { ...current, address: page.address, pageTitle: page.title || current.pageTitle },
    );
  }, []);

  const createProject = useCallback(
    async (spaceId: string, name: string) => {
      try {
        const project = await api.createProject(spaceId, name);
        setProjects((all) => [...all.filter((one) => one.id !== project.id), project]);
        setForm((current) => ({ ...current, spaceId, projectId: project.id }));
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api],
  );

  const shownRecording = picture?.recording ?? null;
  const version = shownRecording?.version;

  return {
    phase,
    finding,
    form,
    edit: useCallback((fields) => setForm((current) => ({ ...current, ...fields })), []),
    fillPage,
    pictures: pictures.list,
    picture,
    at: picture ? pictures.list.indexOf(picture) : 0,
    src,
    zoom,
    thumb: useCallback((pictureId) => api.picture(pictureId, 'thumb'), [api]),
    showPicture: useCallback((one) => setPictures((all) => show(all, one)), []),
    movePicture: useCallback((one, to) => setPictures((all) => movedTo(all, one, to)), []),
    removePicture: useCallback((one) => setPictures((all) => without(all, one)), []),
    removedAt: pictures.removed ? pictures.removed.at + 1 : null,
    bringBack: useCallback(() => setPictures(broughtBack), []),
    takePicture,
    addPictures,
    adding,
    recording: {
      of: shownRecording,
      any: recordedOf(pictures.list) !== null,
      reviewing: reviewing && shownRecording !== null,
      review: useCallback(() => setReviewing(true), []),
      toPicture,
      cut: ends !== null && ends.version === shownRecording?.version ? ends.cut : null,
      setCut: useCallback(
        (cut: Cut) => version !== undefined && setEnds({ version, cut }),
        [version],
      ),
      load: useCallback((one: string) => api.recording(id, one), [api, id]),
      take: takeRecording,
      remove: removeRecording,
    },
    problem,
    marks: picture?.history.now ?? NO_MARKS,
    setMarks: useCallback(
      (marks) => setPictures((all) => withMarks(all, (history) => changed(history, marks))),
      [],
    ),
    undo: useCallback(() => setPictures((all) => withMarks(all, undone)), []),
    redo: useCallback(() => setPictures((all) => withMarks(all, redone)), []),
    canUndo: (picture?.history.past.length ?? 0) > 0,
    canRedo: (picture?.history.next.length ?? 0) > 0,
    spaces,
    projects,
    testing,
    choose: useCallback(
      (spaceId, projectId) => setForm((current) => ({ ...current, spaceId, projectId })),
      [],
    ),
    createProject,
    reply,
    saving,
    error,
    save,
    uncovered,
    updateLinks,
    leave,
  };
}
