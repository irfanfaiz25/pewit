import { useCallback, useEffect, useState } from 'react';
import {
  toUiError,
  type DataApi,
  type NewTemplate,
  type Template,
  type TemplatePatch,
  type UiError,
} from '@/lib/ipc/data';

/** Monday to Thursday, 09:00: the daily standup preset. */
export const STANDUP_PRESET: NewTemplate = {
  name: 'Daily standup',
  days: 0b0001111,
  time: '09:00',
  spaceIds: [],
  sections: ['done', 'plan', 'blockers', 'notes'],
  format: 'markdown',
};

export interface CheckinTemplates {
  templates: Template[] | null;
  error: UiError | null;
  add: (template: NewTemplate) => Promise<boolean>;
  change: (id: string, patch: TemplatePatch) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}

/** The check-in templates, for Settings. */
export function useCheckinTemplates(api: DataApi): CheckinTemplates {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  const load = useCallback(async () => {
    try {
      setTemplates(await api.checkinTemplatesList());
    } catch (failure) {
      setError(toUiError(failure));
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const attempt = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work();
        setError(null);
        await load();
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [load],
  );

  return {
    templates,
    error,
    add: (template) => attempt(() => api.checkinTemplatesCreate(template)),
    change: (id, patch) => attempt(() => api.checkinTemplatesUpdate(id, patch)),
    remove: (id) => attempt(() => api.checkinTemplatesDelete(id)),
  };
}
