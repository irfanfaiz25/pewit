import { useEffect, type RefObject } from 'react';

/** How many pictures of the recording stand in its track. */
const FRAMES = 9;

/** Resolves when the element says so, and rejects when it cannot. */
const once = (video: HTMLVideoElement, name: string) =>
  new Promise<void>((resolve, reject) => {
    video.addEventListener(name, () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('unreadable')), { once: true });
  });

/** Gives the canvas as many pixels as it takes on the screen. */
const fit = (canvas: HTMLCanvasElement) => {
  const { width, height } = canvas.getBoundingClientRect();
  canvas.width = Math.round(width * window.devicePixelRatio);
  canvas.height = Math.round(height * window.devicePixelRatio);
};

/** Draws pictures of the recording into the track, from left to right. Without them the track is plain. */
export function useFilm(
  canvas: RefObject<HTMLCanvasElement | null>,
  src: string | null | undefined,
  ms: number,
) {
  useEffect(() => {
    const target = canvas.current;
    const brush = target?.getContext('2d');
    if (!target || !brush || !src) return;
    let left = false;
    fit(target);
    // Another element, so the one that plays stays where it is.
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const draw = async () => {
      const ready = once(video, 'loadeddata');
      video.src = src;
      await ready;
      const wide = target.width / FRAMES;
      const scale = Math.max(wide / video.videoWidth, target.height / video.videoHeight);
      const [w, h] = [wide / scale, target.height / scale];
      for (let index = 0; index < FRAMES; index += 1) {
        const there = once(video, 'seeked');
        video.currentTime = ((index + 0.5) * ms) / FRAMES / 1000;
        await there;
        if (left) return;
        brush.drawImage(
          video,
          (video.videoWidth - w) / 2,
          (video.videoHeight - h) / 2,
          w,
          h,
          index * wide,
          0,
          wide,
          target.height,
        );
      }
    };
    draw().catch(() => undefined);
    return () => {
      left = true;
      video.removeAttribute('src');
      video.load();
    };
  }, [canvas, src, ms]);
}
