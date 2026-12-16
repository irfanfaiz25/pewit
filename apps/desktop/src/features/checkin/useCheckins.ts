import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import {
  toUiError,
  type Checkin,
  type DataApi,
  type Draft,
  type Format,
  type Template,
  type UiError,
} from '@/lib/ipc/data';

export interface CheckinsState {
  /** Drafts waiting for the user, newest first. */
  pending: Checkin[];
  /** Saved check-ins, newest first. */
  history: Checkin[];
  templates: Template[];
  error: UiError | null;
  /** "Check in now": makes a draft of a template at this moment. */
  start: (templateId: string) => Promise<boolean>;
  /** Stores the edited draft; true when it was stored. */
  saveDraft: (id: string, draft: Draft) => Promise<boolean>;
  /** The text to copy: stores the draft first, so the text matches what is on screen. */
  textOf: (id: string, draft: Draft, format?: Format) => Promise<string | null>;
  /** Stores the draft and moves it to the history. */
  finish: (id: string, draft: Draft) => Promise<boolean>;
  discard: (id: string) => Promise<boolean>;
  dismissError: () => void;
}

/** The check-ins of the user: drafts, history and templates. Reloads when anything changes. */
export function useCheckins(api: DataApi, language: string): CheckinsState {
  const [pending, setPending] = useState<Checkin[]>([]);
  const [history, setHistory] = useState<Checkin[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState<UiError | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const [overview, list] = await Promise.all([
        api.checkinsOverview(),
        api.checkinTemplatesList(),
      ]);
      if (mine !== request.current) return;
      setPending(overview.pending);
      setHistory(overview.history);
      setTemplates(list);
    } catch (failure) {
      if (mine === request.current) setError(toUiError(failure));
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  useReloadOnChange(api, load);

  const attempt = useCallback(async <T>(work: () => Promise<T>): Promise<{ value: T } | null> => {
    try {
      const value = await work();
      setError(null);
      return { value };
    } catch (failure) {
      setError(toUiError(failure));
      return null;
    }
  }, []);

  const start = useCallback(
    async (templateId: string) => (await attempt(() => api.checkinsStart(templateId))) !== null,
    [api, attempt],
  );
  const saveDraft = useCallback(
    async (id: string, draft: Draft) =>
      (await attempt(() => api.checkinsUpdateDraft(id, draft))) !== null,
    [api, attempt],
  );
  const textOf = useCallback(
    async (id: string, draft: Draft, format?: Format) => {
      const result = await attempt(async () => {
        await api.checkinsUpdateDraft(id, draft);
        return api.checkinsRender(id, language, format);
      });
      return result ? result.value : null;
    },
    [api, attempt, language],
  );
  const finish = useCallback(
    async (id: string, draft: Draft) => {
      const result = await attempt(async () => {
        await api.checkinsUpdateDraft(id, draft);
        return api.checkinsSave(id, language);
      });
      return result !== null;
    },
    [api, attempt, language],
  );
  const discard = useCallback(
    async (id: string) => (await attempt(() => api.checkinsDiscard(id))) !== null,
    [api, attempt],
  );

  return {
    pending,
    history,
    templates,
    error,
    start,
    saveDraft,
    textOf,
    finish,
    discard,
    dismissError: useCallback(() => setError(null), []),
  };
}
