import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { MUSIC_STYLES, type MusicStyle, type Track } from '@/lib/ipc/music';
import { expectAccessible } from '@/test/a11y';
import { MusicMessage, MusicPill, MusicStrip, MusicTab, PILL_MS } from './MusicViews';
import { MusicSection } from './MusicSection';
import { aState, aTrack } from '@/test/music';
import type { Music } from './useMusic';

const frame = { width: 640, height: 260, radius: 22, topRadius: 0, ear: 14 };
const press = vi.fn(() => Promise.resolve(true));
const music = (part: Partial<Music> = {}): Music => ({
  state: aState(),
  track: aTrack(),
  art: null,
  act: press,
  setPrefs: vi.fn(() => Promise.resolve()),
  failed: false,
  ...part,
});
const tab = (style: MusicStyle, track: Track | null, part: Partial<Music> = {}, still = false) => (
  <MusicTab
    music={music({
      state: aState({ track, prefs: { enabled: true, style, announce: true } }),
      track,
      ...part,
    })}
    frame={frame}
    shown
    reducedMotion={still}
    onOpenSettings={() => {}}
  />
);

beforeEach(async () => {
  press.mockClear();
  await i18n.changeLanguage('en');
});

describe.each(MUSIC_STYLES)('the %s look', (style) => {
  const common = { music: music(), style, frame, shown: true, reducedMotion: false };

  it('names what plays and works its buttons and its slider', async () => {
    const user = userEvent.setup();
    const { container } = render(tab(style, aTrack({ playing: false })));
    expect(screen.getByTestId('music-title')).toHaveTextContent('Evening Porch');
    expect(screen.getByText('Dry Season Sky, Spotify')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(press.mock.calls).toEqual([
      [{ do: 'previous' }],
      [{ do: 'play_pause' }],
      [{ do: 'next' }],
    ]);
    const slider = screen.getByRole('slider', { name: 'Place in the track' });
    expect(slider).toHaveAttribute('aria-valuetext', '0:50 of 3:20');
    fireEvent.change(slider, { target: { value: '100000' } });
    expect(press).toHaveBeenCalledTimes(3);
    // The keyboard and VoiceOver have no "let go": the last step counts, once.
    fireEvent.change(slider, { target: { value: '105000' } });
    await waitFor(() => expect(press).toHaveBeenLastCalledWith({ do: 'seek', ms: 105_000 }));
    // A drag moves the track when it ends, also when macOS ends it.
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '20000' } });
    fireEvent.pointerCancel(slider);
    expect(press).toHaveBeenLastCalledWith({ do: 'seek', ms: 20_000 });
    expect(press).toHaveBeenCalledTimes(5);
    await expectAccessible(container);
  });

  it('draws a track that says little: no artwork, artist, length or buttons', () => {
    const poor = aTrack({
      artist: '',
      durationMs: null,
      canNext: false,
      canPrevious: false,
      canPlayPause: false,
      canSeek: false,
    });
    render(tab(style, poor));
    expect(screen.getAllByTestId('album-none').length).toBeGreaterThan(0);
    expect(screen.getByText('Spotify')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
    expect(screen.getByTestId('music-times').textContent).not.toContain('/');
  });

  it('shows the album, and a cover of its own when the picture is broken', () => {
    const { container } = render(tab(style, aTrack(), { art: 'data:image/png;base64,x' }));
    const picture = container.querySelector('img');
    expect(picture).not.toBeNull();
    fireEvent.error(picture as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getAllByTestId('album-none').length).toBeGreaterThan(0);
  });

  it('stands still while paused, hidden or under Reduce Motion', () => {
    const stage = () => screen.getByTestId('music-pill');
    const pill = (part: object) => (
      <MusicPill {...common} track={aTrack()} middleSeen={false} {...part} />
    );
    const { rerender } = render(pill({}));
    expect(stage()).not.toHaveAttribute('data-paused');
    rerender(pill({ track: aTrack({ playing: false }) }));
    expect(stage()).toHaveAttribute('data-paused');
    expect(stage()).not.toHaveAttribute('data-still');
    rerender(pill({ shown: false }));
    expect(stage()).toHaveAttribute('data-paused');
    expect(stage()).toHaveAttribute('data-hidden');
    rerender(pill({ reducedMotion: true }));
    expect(stage()).toHaveAttribute('data-still');
  });

  it('redraws the pill only every few seconds, but shows a jump at once', () => {
    vi.useFakeTimers();
    try {
      let draws = 0;
      const count = () => (draws += 1);
      const pill = (track: Track) => (
        <Profiler id="pill" onRender={count}>
          <MusicPill {...common} track={track} middleSeen={false} />
        </Profiler>
      );
      const { rerender } = render(pill(aTrack()));
      act(() => vi.advanceTimersByTime(10));
      const before = draws;
      act(() => vi.advanceTimersByTime(PILL_MS - 100));
      expect(draws).toBe(before);
      act(() => vi.advanceTimersByTime(100));
      expect(draws).toBeGreaterThan(before);
      const later = draws;
      rerender(pill(aTrack({ positionMs: 150_000 })));
      act(() => vi.advanceTimersByTime(0));
      expect(draws).toBeGreaterThan(later);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the title in the pill only where the middle can be seen', () => {
    const { rerender } = render(<MusicPill {...common} track={aTrack()} middleSeen={false} />);
    expect(screen.queryByText('Evening Porch')).toBeNull();
    rerender(<MusicPill {...common} track={aTrack()} middleSeen />);
    expect(screen.getByText('Evening Porch')).toBeInTheDocument();
  });

  it('opens the tab from the message, and has its row on Home', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const { unmount } = render(
      <MusicMessage {...common} track={aTrack()} top={38} onOpen={open} />,
    );
    await user.click(screen.getByRole('button', { name: 'Open the Music tab: Evening Porch' }));
    expect(open).toHaveBeenCalledOnce();
    unmount();
    const { container } = render(<MusicStrip {...common} track={aTrack()} />);
    expect(screen.getByRole('region', { name: 'Now playing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    await expectAccessible(container);
  });

  it('keeps its buttons out of the tab order while the panel is closed', () => {
    render(<MusicStrip {...common} track={aTrack()} shown={false} />);
    for (const button of screen.getAllByRole('button'))
      expect(button).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('slider')).toHaveAttribute('tabindex', '-1');
  });
});

describe('dragging what a look draws', () => {
  const rect = { left: 0, top: 0, width: 640, height: 260 } as DOMRect;
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect);
  });
  afterEach(() => vi.restoreAllMocks());

  it('goes to the place on the edge that is pressed, once, when the person lets go (Aura)', () => {
    render(tab('aura', aTrack()));
    const grip = screen.getByTestId('music-edge-grip');
    // The middle of the bottom edge is the middle of the track.
    fireEvent.pointerDown(grip, { clientX: 320, clientY: 258, button: 0 });
    expect(press).not.toHaveBeenCalled();
    expect(screen.getByTestId('music-times')).toHaveTextContent('1:40 / 3:20');
    fireEvent.pointerUp(grip);
    expect(press).toHaveBeenCalledExactlyOnceWith({ do: 'seek', ms: 100_000 });
  });

  it('pulls the tape under its needle, and leaves the track alone when it is only pressed (Tape)', () => {
    render(tab('tape', aTrack({ playing: false })));
    const grip = screen.getByTestId('music-tape-grip');
    fireEvent.pointerDown(grip, { clientX: 300, button: 0 });
    fireEvent.pointerUp(grip);
    expect(press).not.toHaveBeenCalled();
    // 40 px to the left is ten seconds on.
    fireEvent.pointerDown(grip, { clientX: 300, button: 0 });
    fireEvent.pointerMove(grip, { clientX: 260 });
    fireEvent.pointerCancel(grip);
    expect(press).toHaveBeenCalledExactlyOnceWith({ do: 'seek', ms: 60_000 });
  });

  it('cannot be dragged when the player cannot be moved', () => {
    const { unmount } = render(tab('aura', aTrack({ canSeek: false })));
    expect(screen.queryByTestId('music-edge-grip')).toBeNull();
    unmount();
    render(tab('tape', aTrack({ canSeek: false })));
    fireEvent.pointerDown(screen.getByTestId('music-tape-grip'), { clientX: 300, button: 0 });
    fireEvent.pointerMove(screen.getByTestId('music-tape-grip'), { clientX: 200 });
    fireEvent.pointerUp(screen.getByTestId('music-tape-grip'));
    expect(press).not.toHaveBeenCalled();
  });
});

describe('the Music tab without a track', () => {
  it('says that nothing plays, or that macOS gives nothing', () => {
    const { rerender } = render(tab('aura', null));
    expect(screen.getByRole('status')).toHaveTextContent('Nothing is playing');
    rerender(tab('aura', null, { state: aState({ status: 'unavailable', track: null }) }));
    expect(screen.getByRole('status')).toHaveTextContent('Music is not available on this Mac');
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument();
  });
});

describe('Settings → Music', () => {
  const off = { enabled: false, style: 'aura', announce: true } as const;

  it('turns on, picks a look and stops the message', async () => {
    const user = userEvent.setup();
    const state = music({ state: aState({ prefs: off, status: 'off', track: null }) });
    const { container } = render(<MusicSection music={state} />);
    expect(screen.getByRole('radio', { name: /Aura/ })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Show music in the notch' }));
    expect(state.setPrefs).toHaveBeenLastCalledWith({ ...off, enabled: true });
    await user.click(screen.getByRole('radio', { name: /Sticker/ }));
    expect(state.setPrefs).toHaveBeenLastCalledWith({ ...off, style: 'sticker' });
    await user.click(screen.getByRole('switch', { name: 'Say when a new track starts' }));
    expect(state.setPrefs).toHaveBeenLastCalledWith({ ...off, announce: false });
    await expectAccessible(container);
  });

  it('offers to try again when macOS gives nothing, and says when saving failed', async () => {
    const user = userEvent.setup();
    const state = music({ state: aState({ status: 'unavailable', track: null }), failed: true });
    render(<MusicSection music={state} />);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.setPrefs).toHaveBeenLastCalledWith(aState().prefs);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save this');
  });

  it('cannot be changed before the stored choice is known', () => {
    render(<MusicSection music={music({ state: null, track: null })} />);
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});
