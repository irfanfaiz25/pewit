import { vi } from 'vitest';
import type { MusicApi, MusicState, Track } from '@/lib/ipc/music';

/** A track as Rust sends it, for tests. */
export function aTrack(part: Partial<Track> = {}): Track {
  return {
    id: 't1',
    title: 'Evening Porch',
    artist: 'Dry Season Sky',
    album: 'Rain',
    source: 'Spotify',
    durationMs: 200_000,
    positionMs: 50_000,
    atMs: Date.now(),
    rate: 1,
    playing: true,
    artId: null,
    canPlayPause: true,
    canNext: true,
    canPrevious: true,
    canSeek: true,
    ...part,
  };
}

export function aState(part: Partial<MusicState> = {}): MusicState {
  return {
    prefs: { enabled: true, style: 'aura', announce: true },
    status: 'on',
    track: aTrack(),
    ...part,
  };
}

/** An API that answers with `state` and lets a test send another one. */
export function fakeMusicApi(state: MusicState) {
  let current = state;
  let send: (next: MusicState) => void = () => {};
  const api = {
    get: vi.fn(() => Promise.resolve(current)),
    set: vi.fn((prefs: MusicState['prefs']) => {
      current = { ...current, prefs };
      return Promise.resolve(current);
    }),
    art: vi.fn((id: string): Promise<string | null> =>
      Promise.resolve(`data:image/png;base64,${id}`),
    ),
    act: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn((callback: (next: MusicState) => void) => {
      send = callback;
      return Promise.resolve(() => {});
    }),
  } satisfies MusicApi;
  return {
    api,
    push: (next: MusicState) => {
      current = next;
      send(next);
    },
  };
}
