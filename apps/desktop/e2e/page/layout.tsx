import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import i18n from '@/lib/i18n';
import '@/styles/index.css';
import { Reveal } from '@/app/notch/Reveal';
import { MusicMessage, MusicStrip, MusicTab } from '@/features/music/MusicViews';
import type { Music } from '@/features/music/useMusic';
import { NotesSection } from '@/features/notes/NotesSection';
import type { NotesState } from '@/features/notes/useNotes';
import { PanelSizeContext, sizeFor } from '@/features/panel/panelSize';
import type { RemindersState } from '@/features/reminders/useReminders';
import type { Note } from '@/lib/ipc/data';
import type { MusicStyle, Track } from '@/lib/ipc/music';

// One part of the app at a given width and language, for the tests of how things are laid out (21B). What it shows is in
// the address: `show`, `width`, `lang`, and for music `style`, `title`, `at` (ms) and `paused`.
const ask = new URLSearchParams(location.search);
const width = Number(ask.get('width') ?? 640);
const nothing = () => {};
const yes = () => Promise.resolve(true);

const note = (id: string, title: string, body: string): Note => ({
  id,
  spaceId: 's1',
  title,
  body,
  pinned: false,
  color: 'butter',
  popped: false,
  createdAt: 0,
  updatedAt: 0,
});
const NOTES = [
  note('n1', 'First', 'one'),
  note('n2', 'Meeting', 'Call the vendor\n\n- [ ] ask for the price\n- [ ] send the plan'),
  note('n3', 'Third', 'three'),
  note('n4', 'Fourth', 'four'),
];

const notes: NotesState = {
  notes: NOTES,
  loading: false,
  error: null,
  lastDeleted: null,
  create: yes,
  save: yes,
  lastEdited: null,
  offerEditUndo: nothing,
  undoEdit: nothing,
  setPinned: nothing,
  setColor: nothing,
  remove: nothing,
  lastMoved: null,
  move: nothing,
  undoMove: nothing,
  popOut: nothing,
  popIn: nothing,
  undoDelete: nothing,
  lastPromoted: null,
  promote: nothing,
  undoPromote: nothing,
  openPromoted: nothing,
  dismissError: nothing,
};
const reminders: RemindersState = {
  reminders: [],
  waiting: [],
  next: null,
  forTarget: () => undefined,
  error: null,
  lastDeleted: null,
  snooze: nothing,
  done: nothing,
  remove: nothing,
  undoDelete: nothing,
  saveFor: yes,
  quickAdd: yes,
  dismissError: nothing,
};

function Notes() {
  return (
    <PanelSizeContext value={sizeFor(width)}>
      <NotesSection
        state={notes}
        reminders={reminders}
        now={{ date: '2026-12-16', time: '08:00' }}
        // As the notch does: every part comes in on its own.
        reveal={(index, node) => (
          <Reveal show index={index}>
            {node}
          </Reveal>
        )}
        onMakeTasks={nothing}
      />
    </PanelSizeContext>
  );
}

function MusicPlace() {
  const [startedAt] = useState(() => Date.now());
  const style = (ask.get('style') ?? 'aura') as MusicStyle;
  const track: Track = {
    id: 't1',
    title: ask.get('title') ?? 'Evening Porch',
    artist: 'Dry Season Sky',
    album: '',
    source: 'Spotify',
    durationMs: 200_000,
    positionMs: Number(ask.get('at') ?? 60_000),
    atMs: startedAt,
    rate: 1,
    playing: !ask.has('paused'),
    artId: null,
    canPlayPause: true,
    canNext: true,
    canPrevious: true,
    canSeek: true,
  };
  const music: Music = {
    state: { prefs: { enabled: true, style, announce: true }, status: 'on', track },
    track,
    art: null,
    act: yes,
    setPrefs: () => Promise.resolve(),
    failed: false,
  };
  const common = { music, shown: true, reducedMotion: ask.has('reduced') };
  if (ask.get('show') === 'strip') return <MusicStrip {...common} track={track} style={style} />;
  const frame = { width, height: 290, radius: 22, topRadius: 0, ear: 14 };
  if (ask.get('show') === 'message') {
    return (
      <div className="relative" style={{ height: 110 }}>
        <MusicMessage
          {...common}
          track={track}
          style={style}
          frame={{ ...frame, height: 110 }}
          top={32}
          onOpen={nothing}
        />
      </div>
    );
  }
  return <MusicTab {...common} frame={frame} onOpenSettings={nothing} />;
}

void i18n.changeLanguage(ask.get('lang') ?? 'en').then(() => {
  const root = document.getElementById('root');
  if (!root) return;
  createRoot(root).render(
    <div className="bg-notch" data-testid="place" style={{ width, margin: 24 }}>
      {ask.get('show') === 'note' ? <Notes /> : <MusicPlace />}
    </div>,
  );
});
