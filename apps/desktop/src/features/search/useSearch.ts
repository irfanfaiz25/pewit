import { useEffect, useRef, useState } from 'react';
import { toUiError, type DataApi, type SearchHit, type UiError } from '@/lib/ipc/data';

const SEARCH_DEBOUNCE_MS = 120;

export interface SearchState {
  query: string;
  setQuery: (query: string) => void;
  /** Hits for the current query; empty while the query is blank. */
  hits: SearchHit[];
  /** True once the hits belong to the current query. */
  settled: boolean;
  error: UiError | null;
}

/** Searches todos and notes in every Space as the user types. */
export function useSearch(api: DataApi): SearchState {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ query: string; hits: SearchHit[] }>({
    query: '',
    hits: [],
  });
  const [error, setError] = useState<UiError | null>(null);
  const latest = useRef(0);
  const trimmed = query.trim();

  useEffect(() => {
    const mine = ++latest.current;
    if (!trimmed) return;
    const timer = setTimeout(() => {
      api
        .search(trimmed)
        .then((hits) => {
          if (mine !== latest.current) return;
          setResult({ query: trimmed, hits });
          setError(null);
        })
        .catch((failure: unknown) => {
          if (mine === latest.current) setError(toUiError(failure));
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [api, trimmed]);

  return {
    query,
    setQuery,
    hits: trimmed && result.query === trimmed ? result.hits : [],
    settled: trimmed !== '' && result.query === trimmed,
    error,
  };
}
