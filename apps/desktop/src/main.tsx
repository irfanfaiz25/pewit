import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { EditorWindow } from '@/app/editor/EditorWindow';
import { ReaderWindow } from '@/app/reader/ReaderWindow';
import { NotchPanel } from '@/app/notch/NotchPanel';
import { StickyPanel } from '@/app/sticky/StickyPanel';
import '@/lib/i18n';
import { useAppearanceSync } from '@/features/settings/useAppearance';
import { tauriAppearanceApi } from '@/lib/ipc/appearance';
import '@/styles/index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// One bundle, several windows: the native side picks the view with `?w=<name>`.
const params = new URLSearchParams(window.location.search);
const windowName = params.get('w') ?? 'main';
const docId = params.get('doc');
document.documentElement.dataset.window = windowName;

function Root() {
  // Every window shows the look and the language chosen in Settings.
  useAppearanceSync(tauriAppearanceApi);
  if (windowName === 'notch') return <NotchPanel />;
  if (windowName === 'sticky') return <StickyPanel />;
  if (windowName === 'editor' && docId) return <EditorWindow docId={docId} />;
  if (windowName === 'reader' && docId) return <ReaderWindow docId={docId} />;
  return <App />;
}

createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
