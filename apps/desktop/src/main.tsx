import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { NotchPanel } from '@/app/notch/NotchPanel';
import { StickyPanel } from '@/app/sticky/StickyPanel';
import '@/lib/i18n';
import { offerFrom, problemFrom } from '@/features/findings/page';
import { useAppearanceSync } from '@/features/settings/useAppearance';
import { tauriAppearanceApi } from '@/lib/ipc/appearance';
import '@/styles/index.css';

// The doc editor, the reading view and a popped note are chunks of their own (D-070): the panels, which start
// with the Mac, never load CodeMirror or the Markdown renderer for them.
const EditorWindow = lazy(() =>
  import('@/app/editor/EditorWindow').then((module) => ({ default: module.EditorWindow })),
);
const NoteWindow = lazy(() =>
  import('@/app/note/NoteWindow').then((module) => ({ default: module.NoteWindow })),
);
const ReaderWindow = lazy(() =>
  import('@/app/reader/ReaderWindow').then((module) => ({ default: module.ReaderWindow })),
);

const FindingWindow = lazy(() =>
  import('@/app/finding/FindingWindow').then((module) => ({ default: module.FindingWindow })),
);

const ZoomWindow = lazy(() =>
  import('@/app/zoom/ZoomWindow').then((module) => ({ default: module.ZoomWindow })),
);

const RecordWindow = lazy(() =>
  import('@/app/record/RecordWindow').then((module) => ({ default: module.RecordWindow })),
);

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// One bundle, several windows: the native side picks the view with `?w=<name>`.
const params = new URLSearchParams(window.location.search);
const windowName = params.get('w') ?? 'main';
const docId = params.get('doc');
const noteId = params.get('note');
const findingId = params.get('finding');
const problem = params.get('problem');
document.documentElement.dataset.window = windowName;

function Root() {
  // Every window shows the look and the language chosen in Settings.
  // The notch is hardware and always black, so its panel is always Ink (D-100). The card of a finding belongs to it, and so
  // does the viewer of its pictures and what records the screen for it.
  useAppearanceSync(
    tauriAppearanceApi,
    ['notch', 'finding', 'zoom', 'record'].includes(windowName) ? 'ink' : undefined,
  );
  if (windowName === 'notch') return <NotchPanel />;
  if (windowName === 'sticky') return <StickyPanel />;
  if (windowName === 'editor' && docId) {
    return (
      <Suspense fallback={null}>
        <EditorWindow docId={docId} />
      </Suspense>
    );
  }
  if (windowName === 'note' && noteId) {
    return (
      <Suspense fallback={null}>
        <NoteWindow noteId={noteId} onTop={params.get('top') === '1'} />
      </Suspense>
    );
  }
  if (windowName === 'finding' && findingId) {
    return (
      <Suspense fallback={null}>
        <FindingWindow
          findingId={findingId}
          waiting={params.get('waiting') === '1'}
          offer={offerFrom(params)}
          problem={problemFrom(problem)}
        />
      </Suspense>
    );
  }
  if (windowName === 'zoom') {
    return (
      <Suspense fallback={null}>
        <ZoomWindow />
      </Suspense>
    );
  }
  if (windowName === 'record') {
    return (
      <Suspense fallback={null}>
        <RecordWindow view={params.get('view')} />
      </Suspense>
    );
  }
  if (windowName === 'reader' && docId) {
    return (
      <Suspense fallback={null}>
        <ReaderWindow docId={docId} />
      </Suspense>
    );
  }
  return <App />;
}

createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
