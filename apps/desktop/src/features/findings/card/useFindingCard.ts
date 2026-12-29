import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Space, UiError } from '@/lib/ipc/data';
import { toUiError } from '@/lib/ipc/data';
import type {
  BrowserPage,
  Finding,
  FindingCardApi,
  FindingInput,
  FindingKind,
  Mark,
  Project,
} from '@/lib/ipc/findings';
import { changed, redone, startHistory, undone, type History } from './marks';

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

export interface FindingCard {
  phase: 'loading' | 'ready' | 'gone';
  finding: Finding | null;
  form: Form;
  edit: (fields: Partial<Omit<Form, 'spaceId' | 'projectId'>>) => void;
  /** Fills in what a browser said, unless the person wrote an address meanwhile. */
  fillPage: (page: BrowserPage) => void;
  /** The picture as a `data:` address; null while it loads, `gone` when its file is missing. */
  picture: string | 'gone' | null;
  marks: Mark[];
  setMarks: (marks: Mark[]) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  spaces: Space[];
  projects: Project[];
  choose: (spaceId: string, projectId: string | null) => void;
  /** Makes (or finds) the project of this name in the Space, and chooses it. */
  createProject: (spaceId: string, name: string) => Promise<boolean>;
  /** Replies to what a developer wrote, at once and whatever becomes of the rest. Resolves with whether it was stored. */
  reply: (text: string) => Promise<boolean>;
  saving: boolean;
  error: UiError | null;
  /** Saves and closes. Stays open and says why when it cannot. */
  save: () => Promise<void>;
  /** Saved, but a link still shows what was covered just now: update it, or leave it for later. */
  uncovered: boolean;
  updateLinks: () => Promise<void>;
  /** Closes without saving: a draft with anything in it stays one, an empty one goes. */
  leave: () => Promise<void>;
}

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

/** The card of one finding (D-155): its form and marks, kept as a draft while the person writes. */
export function useFindingCard(
  api: FindingCardApi,
  id: string,
  /** What the notch says after a new finding was saved. */
  savedWords: (title: string, project: string | null) => { title: string; detail: string },
): FindingCard {
  const [phase, setPhase] = useState<FindingCard['phase']>('loading');
  const [finding, setFinding] = useState<Finding | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [history, setHistory] = useState<History>(() => startHistory([]));
  const [picture, setPicture] = useState<FindingCard['picture']>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [saving, setSaving] = useState(false);
  /** What was saved while a link still showed what it covers; an edit after that has to be saved first. */
  const [behind, setBehind] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  /** Saves run one after the other, so an older draft never lands on top of what was saved. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const closing = useRef(false);
  /** What is on the disk now, to see whether there is anything to keep. */
  const kept = useRef('');
  /** The address Pewit filled in by itself: alone it is no reason to keep a draft. */
  const noted = useRef('');

  /** The picture the marks are put on. One taken anew meanwhile is another, and is not saved over. */
  const original = finding?.picture?.original ?? null;
  const input = useMemo<FindingInput>(
    () => ({ ...form, marks: history.now, picture: original, draft: true }),
    [form, history.now, original],
  );
  const uncovered = behind !== null && behind === JSON.stringify(input);
  const inputNow = useRef(input);
  useEffect(() => {
    inputNow.current = input;
  }, [input]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const loaded = await api.get(id);
        if (gone) return;
        const start = formOf(loaded);
        const marks = loaded.picture?.marks ?? [];
        kept.current = JSON.stringify({
          ...start,
          marks,
          picture: loaded.picture?.original ?? null,
          draft: true,
        } satisfies FindingInput);
        noted.current = loaded.address;
        setFinding(loaded);
        setForm(start);
        setHistory(startHistory(marks));
        setPhase('ready');
        if (loaded.picture) {
          const src = await api.picture(id, 'plain').catch(() => 'gone' as const);
          if (!gone) setPicture(src);
        }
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
    return () => {
      gone = true;
    };
  }, [api, id]);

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
    if (!isDraft || phase !== 'ready' || JSON.stringify(input) === kept.current) return;
    const timer = setTimeout(() => {
      if (closing.current) return;
      write(input).then(
        () => setError(null),
        (failure: unknown) => setError(toUiError(failure)),
      );
    }, KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [input, isDraft, phase, write]);

  const save = useCallback(async () => {
    if (closing.current || phase !== 'ready') return;
    const next = { ...inputNow.current, draft: false };
    closing.current = true;
    setSaving(true);
    try {
      const saved = await write(next);
      // Not worth holding the card for when it cannot be told: the tab says it too.
      if (
        next.marks.some((mark) => mark.kind === 'cover') &&
        (await api.uncovered(id).catch(() => false))
      ) {
        // It stays open as what it is now, no longer a draft that keeps itself.
        closing.current = false;
        setFinding(saved);
        setBehind(JSON.stringify(inputNow.current));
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
  }, [api, id, isDraft, phase, projects, savedWords, write]);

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
    if (closing.current) return;
    closing.current = true;
    const now = inputNow.current;
    try {
      if (isDraft) {
        const written =
          now.title.trim() ||
          now.expected.trim() ||
          now.marks.length > 0 ||
          (now.address.trim() && now.address !== noted.current);
        if (!written) {
          await queue.current.catch(() => undefined);
          await api.discard(id);
        } else if (JSON.stringify(now) !== kept.current) {
          await write(now);
        }
      }
      await api.close(id);
    } catch (failure) {
      // Nothing written is thrown away: the card stays and says why.
      closing.current = false;
      setError(toUiError(failure));
    }
  }, [api, id, isDraft, write]);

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

  return {
    phase,
    finding,
    form,
    edit: useCallback((fields) => setForm((current) => ({ ...current, ...fields })), []),
    fillPage,
    picture,
    marks: history.now,
    setMarks: useCallback((marks) => setHistory((now) => changed(now, marks)), []),
    undo: useCallback(() => setHistory(undone), []),
    redo: useCallback(() => setHistory(redone), []),
    canUndo: history.past.length > 0,
    canRedo: history.next.length > 0,
    spaces,
    projects,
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
