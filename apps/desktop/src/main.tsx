import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { NotchPanel } from '@/app/notch/NotchPanel';
import { StickyPanel } from '@/app/sticky/StickyPanel';
import '@/lib/i18n';
import '@/styles/index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// One bundle, several windows: the native side picks the view with `?w=<name>`.
const windowName = new URLSearchParams(window.location.search).get('w') ?? 'main';
document.documentElement.dataset.window = windowName;

createRoot(container).render(
  <StrictMode>
    {windowName === 'notch' ? <NotchPanel /> : windowName === 'sticky' ? <StickyPanel /> : <App />}
  </StrictMode>,
);
