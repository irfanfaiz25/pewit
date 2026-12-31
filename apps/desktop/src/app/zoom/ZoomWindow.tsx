import { ZoomView } from '@/features/findings/zoom/ZoomView';
import { tauriZoomApi } from '@/lib/ipc/zoom';

/** The window of the viewer (`?w=zoom`, D-203). */
export function ZoomWindow() {
  return <ZoomView api={tauriZoomApi} />;
}
