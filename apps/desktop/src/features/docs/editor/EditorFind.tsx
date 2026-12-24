import type { EditorView, ViewUpdate } from '@codemirror/view';
import { useEffect, useMemo, useReducer } from 'react';
import { createPortal } from 'react-dom';
import { FindBar } from '@/components/ui/FindBar';
import { closeSearchPanel, findNext, findPrevious, lookFor, matchesOf, queryOf } from './find';

interface EditorFindProps {
  view: EditorView;
  /** Where the editor wants the bar: above its text. */
  host: HTMLElement;
  /** Calls back with every editor update; returns the unsubscribe. */
  subscribe: (listener: (update: ViewUpdate) => void) => () => void;
}

/** The find bar over the text of a doc. The editor holds what is looked for and which match is selected. */
export function EditorFind({ view, host, subscribe }: EditorFindProps) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => subscribe(() => refresh()), [subscribe]);

  const { doc, selection } = view.state;
  const query = queryOf(view.state);
  const matches = useMemo(() => matchesOf(doc, query), [doc, query]);
  const { from, to } = selection.main;
  const at = matches.findIndex((match) => match.from === from && match.to === to);

  return createPortal(
    <FindBar
      query={query}
      onQuery={(text) => lookFor(view, text)}
      count={matches.length}
      current={at < 0 ? null : at}
      onStep={(direction) => (direction === 1 ? findNext(view) : findPrevious(view))}
      onClose={() => {
        closeSearchPanel(view);
        view.focus();
      }}
    />,
    host,
  );
}
