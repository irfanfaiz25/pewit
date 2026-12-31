import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessageKey, type DataApi, type SearchHit, type Space } from '@/lib/ipc/data';
import { Icon } from '@/components/ui/Icon';
import { SpacePill } from '@/features/spaces/SpacePill';
import { useEscapeLayer } from '@/lib/escapeLayers';
import { useSearch } from './useSearch';

interface SearchViewProps {
  api: DataApi;
  spaces: Space[];
  onOpen: (hit: SearchHit) => void;
  onClose: () => void;
}

/** Search over todos and notes in every Space. Choosing a result opens its Space and tab, or the todo itself. */
export function SearchView({ api, spaces, onOpen, onClose }: SearchViewProps) {
  const { t } = useTranslation();
  const search = useSearch(api);
  const input = useRef<HTMLInputElement>(null);
  // Esc closes the search wherever the focus is, never the panel behind it.
  useEscapeLayer(onClose);

  useEffect(() => {
    input.current?.focus();
  }, []);

  return (
    <div role="search" aria-label={t('search.label')} className="flex min-h-0 flex-1 flex-col">
      <div className="field bg-raised border-line flex h-11 shrink-0 items-center gap-2 rounded-lg border px-4">
        <input
          ref={input}
          type="search"
          value={search.query}
          maxLength={200}
          onChange={(event) => search.setQuery(event.target.value)}
          aria-label={t('search.label')}
          placeholder={t('search.placeholder')}
          className="text-ink placeholder:text-ink-2 min-w-0 flex-1 bg-transparent text-[14px] outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          className="text-ink-2 hover:text-ink font-mono text-[11px]"
        >
          {t('search.close')}
        </button>
      </div>

      <p
        role={search.error ? 'alert' : 'status'}
        className={`mt-2 min-h-4 px-1 font-mono text-[11px] ${search.error ? 'text-warning' : 'text-ink-2'}`}
      >
        {search.error
          ? t(errorMessageKey(search.error), { defaultValue: t('errors.unknown') })
          : search.settled
            ? t('search.count', { count: search.hits.length })
            : ''}
      </p>

      <ul className="-mx-1 mt-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1">
        {search.settled && search.hits.length === 0 && (
          <li className="text-ink-2 px-1 py-3 text-[14px]">{t('search.empty')}</li>
        )}
        {search.hits.map((hit) => (
          <li key={`${hit.kind}-${hit.id}`}>
            <button
              type="button"
              onClick={() => onOpen(hit)}
              data-open-todo={hit.kind === 'todo' ? hit.id : undefined}
              className="ring-inset bg-card border-line hover:bg-sunken flex w-full flex-col gap-0.5 rounded-lg border px-3 py-2 text-left"
            >
              <span className="flex items-center gap-2">
                <span className="text-ink-2 font-mono text-[10px] uppercase">
                  {t(`search.kind.${hit.kind}`)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                  {hit.title || hit.snippet || t('notes.untitled')}
                </span>
                <SpacePill space={spaces.find((space) => space.id === hit.spaceId) ?? null} />
              </span>
              {hit.private && (
                <span className="text-ink-2 flex items-center gap-1 text-[12px]">
                  <Icon name="lock" size="sm" />
                  {t('notes.private.label')}
                </span>
              )}
              {hit.title && hit.snippet && hit.snippet !== hit.title && (
                <span className="text-ink-2 truncate text-[12px]">{hit.snippet}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
