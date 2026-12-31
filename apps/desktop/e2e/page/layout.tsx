import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import i18n from '@/lib/i18n';
import '@/styles/index.css';
import { Reveal } from '@/app/notch/Reveal';
import { IslandView } from '@/app/notch/IslandView';
import { PrayerSection } from '@/features/prayer/PrayerSection';
import { RamadanAsk } from '@/features/prayer/RamadanAsk';
import { PrayerTab } from '@/features/prayer/PrayerTab';
import { HomeView } from '@/features/island/HomeView';
import { NotchTabs, type NotchTab } from '@/features/island/NotchTabs';
import type { NowRow } from '@/lib/ipc/now';
import { askWords } from '@/features/prayer/ask';
import { usePrayer } from '@/features/prayer/usePrayer';
import type {
  Prayer,
  PrayerApi,
  PrayerAsk,
  PrayerPrefs,
  PrayerState,
  TimeName,
} from '@/lib/ipc/prayer';
import { MusicMessage, MusicStrip, MusicTab } from '@/features/music/MusicViews';
import type { Music } from '@/features/music/useMusic';
import { NotesSection } from '@/features/notes/NotesSection';
import { useNoteSecrets } from '@/features/notes/useNoteSecrets';
import { quietPrivacy, quietSecrets } from '@/features/notes/testing';
import type { NotesState } from '@/features/notes/useNotes';
import { FindingsSection } from '@/features/findings/FindingsSection';
import { FindingCardView } from '@/features/findings/card/FindingCardView';
import { useFindingCard } from '@/features/findings/card/useFindingCard';
import { ChooseArea } from '@/features/findings/recording/ChooseArea';
import { RecordBar } from '@/features/findings/recording/RecordBar';
import { TakingHint } from '@/features/findings/recording/TakingHint';
import { RecordStrip } from '@/features/findings/recording/RecordStrip';
import { useRecordingNow } from '@/features/findings/recording/useRecordingNow';
import type { ChooseAreaApi, RecordingNowApi, TakingApi } from '@/lib/ipc/record';
import { ZoomView } from '@/features/findings/zoom/ZoomView';
import { useFindings } from '@/features/findings/useFindings';
import { useShares } from '@/features/share/useShares';
import { PanelSizeContext, sizeFor } from '@/features/panel/panelSize';
import type { RemindersState } from '@/features/reminders/useReminders';
import { aSnapshot, aStep, aTodo, todoStore } from '@/features/todos/open/testing';
import { TodoView } from '@/features/todos/open/TodoView';
import type { DataApi, Note } from '@/lib/ipc/data';
import type {
  Finding,
  FindingMessage,
  FindingCardApi,
  FindingsApi,
  Mark,
  Project,
  TestingSession,
} from '@/lib/ipc/findings';
import { TodoSection } from '@/features/todos/TodoSection';
import type { Workspace } from '@/features/todos/useWorkspace';
import type { MusicStyle, Track } from '@/lib/ipc/music';
import type { ShareApi } from '@/lib/ipc/share';
import type { ZoomApi } from '@/lib/ipc/zoom';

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
  private: id === 'n3',
  secrets: id === 'n2' ? ['a1'] : [],
  createdAt: 0,
  updatedAt: 0,
});
const NOTES = [
  note('n1', 'First', 'one'),
  note(
    'n2',
    'Meeting',
    ask.get('secret')
      ? 'Password: {{secret:a1}} (every 3 months)\n\n- [ ] ask for the price\n\npin is hunter2'
      : 'Call the vendor\n\n- [ ] ask for the price\n- [ ] send the plan',
  ),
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
  privacy: quietPrivacy(
    ask.get('privacy') === 'link'
      ? { asking: { note: note('n1', 'First', 'one'), failed: false } }
      : {},
  ),
  secrets: quietSecrets(),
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

/** Secrets that live as long as the page. */
const values = new Map([['a1', 'Kopi-Senja-42']]);
const secretApi = {
  noteSecretAdd: (_note: string, value: string) => {
    const id = `n${values.size}`;
    values.set(id, value);
    return Promise.resolve(id);
  },
  noteSecretShow: (_note: string, id: string) => Promise.resolve(values.get(id) ?? ''),
  noteSecretCopy: yes,
  noteSecretSettle: () => Promise.resolve(null),
  noteSecretAsk: () => Promise.resolve(false),
  onScreenAway: () => Promise.resolve(nothing),
} as unknown as DataApi;

function Notes() {
  const secrets = useNoteSecrets(secretApi, nothing);
  return (
    <PanelSizeContext value={sizeFor(width)}>
      <NotesSection
        state={{ ...notes, secrets }}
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

const finding = (id: string, title: string, over: Partial<Finding> = {}): Finding => ({
  ...{ id, title, spaceId: 's1', projectId: 'p1', kind: 'issue', state: 'open', round: 1 },
  ...{ urgent: false, expected: '', app: 'Safari', address: 'https://shop.test/cart' },
  ...{ pageTitle: 'Cart', system: 'macOS 26.2', markedBy: null, markedAt: null, returnNote: '' },
  ...{ talk: [], waiting: false },
  ...{ pictures: [], createdAt: Date.UTC(2026, 11, 26), updatedAt: 0, doneAt: null },
  ...over,
});
/** A made-up screen with its number, as large as `ask` says. */
function shot(
  at: number,
  w = Number(ask.get('wide') ?? 1600),
  h = Number(ask.get('high') ?? 900),
): string {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: w, height: h });
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  pen.fillStyle = '#ffffff';
  pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#23395d';
  pen.fillRect(0, 0, w, h / 8);
  pen.fillRect(w / 10, (h * at) / 8, w / 2, h / 10);
  pen.font = `${h / 5}px sans-serif`;
  pen.fillText(`Step ${at}`, w / 10, h * 0.95);
  return canvas.toDataURL('image/png');
}
/** With `marks`: what is drawn on each of them, as JSON. */
const MARKS = JSON.parse(ask.get('marks') ?? '[]') as Mark[];
/** With `pictures`: that many steps. */
const STEPS = Array.from({ length: Number(ask.get('pictures') ?? 0) }, (_, at) => ({
  ...{ id: `p${at + 1}`, original: `o${at + 1}`, version: 'v1', path: '', marks: MARKS },
  width: Number(ask.get('wide') ?? 1600),
  height: Number(ask.get('high') ?? 900),
  // With `recording` the first is of the film the tests of the shared page have.
  recording:
    ask.has('recording') && at === 0 ? { version: 'film', ms: 8000, bytes: 1_890_000 } : null,
}));
const picture = (id: string) => Promise.resolve(shot(Number(id.slice(1))));
/** With `expected`: that many lines of it. */
const EXPECTED = {
  expected: Array.from(
    { length: Number(ask.get('expected') ?? 0) },
    (_, at) => `${at + 1}. Pay`,
  ).join('\n'),
};
const FINDINGS = [
  finding('f1', 'The total leaves out the tax'),
  finding('f2', 'Nobody can pay with a card', { urgent: true, round: 2 }),
  finding('f3', 'The button is too small', { kind: 'idea', projectId: null }),
  finding('f4', 'The logo is blurred', {
    ...{ state: 'fixed', urgent: true, markedBy: 'Budi', pictures: STEPS },
    ...(ask.has('expected') ? EXPECTED : {}),
  }),
  finding('f5', 'A typo in the title', { state: 'done' }),
];
// `many=500` for how fast a long list is (21L).
const MANY = Array.from({ length: Number(ask.get('many') ?? 0) }, (_, i) =>
  finding(`m${i}`, `Finding number ${i}: the total is wrong`, { urgent: i % 9 === 0 }),
);
const said = (id: string, over: Partial<FindingMessage>): FindingMessage => ({
  ...{ id, from: 'developer', kind: 'question', by: 'Raka', round: 1, text: 'Which card?' },
  at: Date.UTC(2026, 11, 27, 3, 42),
  ...over,
});
const REPLIED = said('m2', { from: 'tester', kind: 'reply', by: '', text: 'Mastercard only.' });
/** With `talk`: a long question, and one that is meant to be like this. */
const WAITING = [
  finding('f6', 'Paying with a card always fails', {
    waiting: true,
    urgent: true,
    talk: [
      said('m1', {}),
      REPLIED,
      said('m3', { by: 'Rakaputra '.repeat(6).trim(), text: 'Still works for me. '.repeat(12) }),
    ],
  }),
  finding('f7', 'The button is grey', {
    waiting: true,
    talk: [said('m4', { kind: 'intended', by: 'Dina', text: 'x'.repeat(120) })],
  }),
  finding('f8', 'The menu is late', { talk: [said('m5', {}), REPLIED] }),
];
const PROJECTS: Project[] = [
  { id: 'p1', spaceId: 's1', name: 'New checkout', createdAt: 0, updatedAt: 0 },
];
/** `testing=on` or `testing=over`. */
const ON: TestingSession = {
  ...{ spaceId: 's1', spaceName: 'Office', projectId: 'p1', projectName: 'New checkout' },
  ...{ startedAt: 0, endedAt: null, findings: 12, urgent: 2, drafts: 3 },
};
const SESSION = { on: ON, over: { ...ON, endedAt: 1 } }[ask.get('testing') ?? ''] ?? null;
const never = () => Promise.resolve(nothing);
/** Only what is asked for while the parts are looked at. */
const findingsApi = {
  any: yes,
  list: () => Promise.resolve(ask.has('talk') ? [...WAITING, ...FINDINGS] : [...FINDINGS, ...MANY]),
  projects: () => Promise.resolve(PROJECTS),
  look: () => Promise.resolve(),
  copy: yes,
  copyWithLink: yes,
  onChanged: never,
  testing: () => Promise.resolve(SESSION),
  startTesting: () => Promise.resolve({ ...ON, findings: 0 }),
  picture,
  retake: () => picture('p7'),
} as Partial<FindingsApi> as FindingsApi;
const sharesApi = {
  list: () => Promise.resolve([]),
  enabled: yes,
  onChanged: never,
} as Partial<ShareApi> as ShareApi;
const FILM = new URL('../../../../services/share/e2e/fixtures/recording.mp4', import.meta.url).href;
/** How many lines the card asked room for, as its window would give it (`card::grown`). */
let onRoom: (moreLines: number) => void = nothing;
const cardApi = {
  makeRoom: (_id, moreLines) => {
    onRoom(moreLines);
    return Promise.resolve();
  },
  testing: () => Promise.resolve(SESSION),
  get: () =>
    Promise.resolve(
      ask.has('talk')
        ? { ...(WAITING[0] as Finding), ...EXPECTED, pictures: STEPS }
        : finding('f2', '', {
            ...{ ...EXPECTED, urgent: ask.has('urgent'), pictures: STEPS },
            ...(ask.has('recording') && { state: 'draft' as const }),
          }),
    ),
  projects: () => Promise.resolve(PROJECTS),
  spaces: () => Promise.resolve(ask.has('testing') ? SPACES : []),
  picture,
  recording: async () => (await fetch(FILM)).blob(),
  cutRecording: (id, _version, cut) => {
    (window as { cut?: unknown }).cut = cut;
    return cardApi.get(id);
  },
  uncovered: () => Promise.resolve({ uncovered: [3], removed: false, recording: false }),
  save: (_id, input) => {
    // What the card asked to store, for the test to read.
    (window as { saved?: unknown }).saved = input;
    return Promise.resolve(finding('f2', input.title, { pictures: STEPS }));
  },
  close: () => Promise.resolve(),
} as Partial<FindingCardApi> as FindingCardApi;

const SPACES = ['Office', 'Personal'].map((name, index) => ({
  ...{ id: `s${index + 1}`, name, color: 'sage' as const, position: index },
  ...{ archived: false, createdAt: 0, updatedAt: 0 },
}));

function Findings() {
  const shares = useShares(sharesApi);
  const state = useFindings(findingsApi, 's1', true);
  return (
    <PanelSizeContext value={sizeFor(width)}>
      <FindingsSection
        state={state}
        space={{ id: 's1', name: 'Office' }}
        spaces={SPACES}
        shares={shares}
      />
    </PanelSizeContext>
  );
}

const saved = (title: string) => ({ title, detail: '' });
function Card() {
  const card = useFindingCard(cardApi, 'f2', saved);
  const view = <FindingCardView card={card} problem={null} offer={null} api={cardApi} />;
  const [moreLines, setMoreLines] = useState(0);
  useEffect(() => {
    onRoom = (count) => setMoreLines((most) => Math.max(most, count));
    return () => {
      onRoom = nothing;
    };
  }, []);
  // As high as the window is made (`domain/findings/card.rs`): the form, the details, and the messages or the pictures.
  const [first] = STEPS;
  const ratio = first ? first.height / first.width : 0;
  const more =
    28 +
    (ask.has('talk') ? 206 : 0) +
    (STEPS.length > 1 ? 86 : 0) +
    (ask.has('recording') ? 134 : 0) +
    moreLines * 18;
  const beside = Math.min((width - 34 - 396) * ratio, 520);
  const height =
    ratio >= 1.2
      ? 68 + Math.max(beside, 244 + more)
      : 284 + more + (first ? Math.min(Math.max(528 * ratio, 110), 340) + 10 : 0);
  return <div style={{ height }}>{view}</div>;
}

// Ashar in Bandung, half an hour before Maghrib. With `prayed` it is marked, with `paused` nothing is asked.
const MAGHRIB = Date.parse('2026-12-31T18:14:00+07:00');
const ASHAR: PrayerAsk = {
  ...{
    prayer: 'ashar',
    name: 'ashar',
    end: 'maghrib',
    endsAt: MAGHRIB,
    time: '18:14',
    estimate: false,
  },
};
const ALL: Prayer[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
let prayerState: PrayerState = {
  prefs: {
    ...{ enabled: true, placeId: 'x', remind: ALL, leadMinutes: 10, atTime: true, onHome: true },
    ...{ inNotch: true, ask: ALL, askMinutes: 30, isyaUntil: 1320, meetings: ALL },
    ...{ jumat: true, ramadan: true, imsakMinutes: 30, iftar: true },
  },
  place: { id: 'x', name: 'Kota Bandung', province: 'Jawa Barat', zone: 'WIB' },
  pending: null,
  date: '2026-12-31',
  today: {
    times: {
      ...{ imsak: 246, subuh: 256, terbit: 336, dhuha: 364 },
      ...{ dzuhur: 716, ashar: 921, maghrib: 1094, isya: 1169 },
    },
    estimate: false,
  },
  next: ask.has('fasting')
    ? { name: 'ashar', at: MAGHRIB - 173 * 60_000, estimate: false }
    : { name: 'maghrib', at: MAGHRIB, estimate: false },
  jumat: ask.has('fasting'),
  fast: ask.has('fasting') ? { name: 'iftar', at: MAGHRIB, estimate: false } : null,
  // Wednesday and September are the longest words there are.
  ramadan: ask.has('ramadan')
    ? {
        ...{ open: ask.get('ramadan') !== 'answered', first: '2027-09-29', days: 29 },
        offered: ['2027-09-28', '2027-09-29', '2027-09-30', '2027-10-01'],
      }
    : null,
  ask: ask.has('paused') ? null : ASHAR,
  prayed: ask.has('prayed'),
  pausedUntil: ask.has('paused') ? '2027-01-02' : null,
  ...{ storedUntil: '2027-12-31', updatedAt: MAGHRIB, downloading: false, problem: null },
};
const becomes = (part: Partial<PrayerState>) => {
  prayerState = { ...prayerState, ...part };
  return Promise.resolve(prayerState);
};
const prayerApi: PrayerApi = {
  get: () => becomes({}),
  set: (prefs: PrayerPrefs) => becomes({ prefs }),
  places: () => Promise.resolve([]),
  update: () => becomes({}),
  retry: () => becomes({}),
  mark: (_, prayed) => becomes({ prayed }),
  later: () => Promise.resolve(),
  pause: (pausedUntil) => becomes({ pausedUntil }),
  ramadan: () => becomes({}),
  onChanged: () => Promise.resolve(nothing),
};

function PrayerPlace() {
  const prayer = usePrayer(prayerApi, { active: false });
  const before = ask.has('fasting') ? 250 : 30;
  return (
    <PrayerTab
      prayer={{ ...prayer, now: MAGHRIB - before * 60_000 }}
      focusable
      onRemind={nothing}
    />
  );
}

function PrayerSettings() {
  return (
    <div className="bg-surface p-5">
      <PrayerSection prayer={usePrayer(prayerApi, { active: false })} api={prayerApi} hasCalendar />
    </div>
  );
}

function PrayerMessage() {
  const name = (ask.get('prayer') ?? 'ashar') as TimeName;
  const about = { ...ASHAR, name };
  return (
    <div className="relative" style={{ height: 88 }}>
      <IslandView
        message={{
          ...{ id: 1, kind: 'prayer_ask', stayMs: 15_000, ask: about, later: !ask.has('last') },
          ...{ reminderId: null, agent: null, findingId: null, prayer: null, meeting: null },
          ramadan: null,
          ...askWords(about, 30, i18n.t),
        }}
        shown
        reducedMotion
        top={32}
        onOpen={nothing}
        onDone={nothing}
        api={{} as never}
        prayer={prayerApi}
      />
    </div>
  );
}

// The words come from Rust (`domain/prayer/meeting.rs`): here as long as they get.
const MEETING: Record<'en' | 'id', { title: string; detail: string }> = {
  en: {
    title: 'Maghrib 18:14, Isha 19:25 (estimate)',
    detail: 'During Quarterly review with the whole team…, 17:30 to 19:45',
  },
  id: {
    title: 'Maghrib 18:14, Isya 19:25 (perkiraan)',
    detail: 'Saat Rapat evaluasi triwulan bersama tim…, 17:30 sampai 19:45',
  },
};

function MeetingMessage() {
  const words = MEETING[ask.get('lang') === 'id' ? 'id' : 'en'];
  return (
    <div className="relative" style={{ height: 88 }}>
      <IslandView
        message={{
          ...{ id: 1, kind: 'prayer_meeting', stayMs: 8_000, later: false, ...words },
          ...{ reminderId: null, agent: null, findingId: null, prayer: null, ask: null },
          ramadan: null,
          meeting: { id: 'm', startsAt: MAGHRIB - 44 * 60_000, lastAt: MAGHRIB },
        }}
        shown
        reducedMotion
        top={32}
        onOpen={nothing}
        onDone={nothing}
        api={{} as never}
      />
    </div>
  );
}

// The words come from Rust (`domain/prayer/ramadan.rs`): here as long as they get.
const RAMADAN: Record<'en' | 'id', { title: string; detail: string }> = {
  en: {
    title: 'Fasting Wednesday?',
    detail: "Ramadan 29 September, by the Mac's calendar",
  },
  id: {
    title: 'Puasa mulai Minggu?',
    detail: 'Ramadan 29 September, menurut kalender Mac',
  },
};

function RamadanMessage() {
  return (
    <div className="relative" style={{ height: 88 }}>
      <IslandView
        message={{
          ...{ id: 1, kind: 'ramadan', stayMs: 15_000, later: false, ramadan: '2027-09-29' },
          ...{ reminderId: null, agent: null, findingId: null, prayer: null, ask: null },
          meeting: null,
          ...RAMADAN[ask.get('lang') === 'id' ? 'id' : 'en'],
        }}
        shown
        reducedMotion
        top={32}
        onOpen={nothing}
        onDone={nothing}
        api={{} as never}
        prayer={prayerApi}
      />
    </div>
  );
}

/** Home on a day of fasting, with the question above it. */
function RamadanHome() {
  const { t } = i18n;
  return (
    <HomeView
      now={{
        list: { rows: [], urgent: 0, more: 0 },
        ...{ loading: false, failed: false, reload: nothing },
      }}
      clock={{ date: '2026-12-31', time: '14:04' }}
      moments={[]}
      fast={t('prayer.fastLine', {
        ...{ name: t('prayer.names.imsak'), time: t('prayer.tomorrow', { time: '04:12 WITA' }) },
        left: t('prayer.left.both', { h: 10, m: 59 }),
      })}
      api={{} as never}
      onOpenTab={nothing}
      onOpenTodo={nothing}
      onFindings={nothing}
      onOpenAgents={nothing}
      onJoin={nothing}
      onCheckCamera={nothing}
      onPrayed={yes}
      focusable
      banner={<RamadanAsk state={prayerState} focusable onAnswer={() => Promise.resolve()} />}
    />
  );
}

/** Home with a meeting that starts in ten minutes, and both its buttons. */
function MeetingHome() {
  return (
    <HomeView
      now={{
        list: { rows: [], urgent: 0, more: 0 },
        ...{ loading: false, failed: false, reload: nothing },
      }}
      clock={{ date: '2026-12-31', time: '17:20' }}
      moments={[
        {
          ...{ key: 'meeting-m', kind: 'meeting', id: 'm', at: 1050, ends: 1185, canJoin: true },
          title: 'Rapat evaluasi triwulan bersama tim',
          prayers: [
            { name: 'maghrib', time: '18:14' },
            { name: 'isya', time: '19:25' },
          ],
        },
      ]}
      api={{} as never}
      onOpenTab={nothing}
      onOpenTodo={nothing}
      onFindings={nothing}
      onOpenAgents={nothing}
      onJoin={nothing}
      onCheckCamera={nothing}
      onPrayed={() => Promise.resolve()}
      focusable
    />
  );
}

// The words come from Rust (`domain/findings/news.rs`): here as long as they get.
function FindingsMessage() {
  const id = ask.get('lang') === 'id';
  const asked = ask.has('asked');
  return (
    <div className="relative" style={{ height: 88 }}>
      <IslandView
        message={{
          ...{ id: 1, stayMs: 12_000, later: false, findingId: 'f1' },
          ...{ reminderId: null, agent: null, prayer: null, meeting: null, ask: null },
          ramadan: null,
          kind: asked ? 'findings_answered' : 'findings_ready',
          title: asked
            ? id
              ? 'Budi bertanya'
              : 'Budi asks'
            : id
              ? 'Budi sudah memperbaiki'
              : 'Budi fixed a finding',
          detail: 'Tombol bayar tidak bisa diklik di S…, Revamp Home Page Lun…',
        }}
        shown
        reducedMotion
        top={32}
        onOpen={nothing}
        onDone={nothing}
        api={{} as never}
      />
    </div>
  );
}

/** The tabs of the notch, as wide as its panel leaves for them. `tabs` puts others first. */
function Tabs() {
  const [active, setActive] = useState<NotchTab>((ask.get('active') ?? 'home') as NotchTab);
  const chosen = ask.get('tabs')?.split(',') as NotchTab[] | undefined;
  return (
    <div className="px-5" style={{ height: 300 }}>
      <NotchTabs
        {...(chosen && { tabs: chosen })}
        active={active}
        onChange={setActive}
        onArrange={nothing}
        focusable
        attention={{ findings: 3 }}
      />
    </div>
  );
}

const late = (id: string, title: string): NowRow =>
  ({ kind: 'overdue', id, title, spaceId: 's1', due: '2026-12-30' }) as Partial<NowRow> as NowRow;

/** Home with late todos whose titles are longer than the row. */
function TodosHome() {
  return (
    <HomeView
      now={{
        list: {
          rows: ['One', 'Two', 'Three'].map((id) =>
            late(id, `${id}: tambah variant id di response esim detail untuk semua negara tujuan`),
          ),
          ...{ urgent: 3, more: 0 },
        },
        ...{ loading: false, failed: false, reload: nothing },
      }}
      clock={{ date: '2026-12-31', time: '17:20' }}
      moments={[]}
      api={{} as never}
      onOpenTab={nothing}
      onOpenTodo={nothing}
      onFindings={nothing}
      onOpenAgents={nothing}
      onJoin={nothing}
      onCheckCamera={nothing}
      onPrayed={() => Promise.resolve()}
      focusable
    />
  );
}

/** The viewer in a window of its own: `width` by `room`, with pictures of 2,560 by 1,440. */
const nameOfStep = (at: number) =>
  i18n.t(at % 2 ? 'findings.zoom.nowAt' : 'findings.check.thenAt', { at: at + 1, count: 3 });
/** With `draw` it is as from a card: pictures twice as large as their copies, to draw on. */
const zoomApi: ZoomApi = {
  shown: () =>
    Promise.resolve({
      title: 'The total leaves out the tax '.repeat(4).trim(),
      pictures: [0, 1, 2].map((at) => ({
        name: nameOfStep(at),
        drawing: ask.has('draw')
          ? { width: 5120, height: 2880, past: [], now: [], next: [] }
          : null,
      })),
      at: 0,
    }),
  picture: (at: number) => Promise.resolve(shot(at, 2560, 1440)),
  draw: (at, step) => {
    const seen = window as { zoomDrawn?: unknown[] };
    (seen.zoomDrawn ??= []).push({ at, step });
    return Promise.resolve();
  },
  close: (at, back) => {
    (window as { zoomClosed?: unknown }).zoomClosed = { at, back };
    return Promise.resolve();
  },
};
const Viewer = () => (
  <div style={{ height: Number(ask.get('room') ?? 600) }}>
    <ZoomView api={zoomApi} />
  </div>
);

/**
 * An open todo with `steps` steps, in a panel as high as the notch's. Long words with `long`, nothing but a title with
 * `bare`, done with `done`. What was stored is in `window.todoCalls`.
 */
const [TITLE, STEP] =
  ask.get('lang') === 'id'
    ? ['Kirim penawaran', 'Cek harga ke tim keuangan']
    : ['Send the offer', 'Check the prices with finance'];
const bare = ask.has('bare');
const openTodo = todoStore(
  aSnapshot({
    todo: aTodo({
      title: ask.has('long') ? `${TITLE} `.repeat(9).trim() : TITLE,
      notes: bare ? '' : 'Harga **final** ada di doc.\n\n- satu\n- dua',
      doneAt: ask.has('done') ? 1 : null,
      dueDate: bare ? null : '2027-01-04',
      dueTime: bare ? null : '10:00',
      seriesId: ask.has('series') ? 'series' : null,
    }),
    series: ask.has('series')
      ? {
          ...{ id: 'series', spaceId: 's1', title: TITLE, notes: '', dueTime: '10:00' },
          ...{ createdAt: 0, updatedAt: 0 },
          rule: { kind: 'weekly', days: 1, start: '2027-01-04', end: null },
        }
      : null,
    reminder: bare
      ? null
      : {
          ...{ id: 'r1', target: { kind: 'todo', id: 't1' }, title: '', spaceId: 's1', dueAt: 0 },
          ...{ date: '2027-01-04', time: '09:30', repeat: 'none', repeatDays: 0 },
          ...{ state: 'scheduled', createdAt: 0, updatedAt: 0 },
        },
    steps: Array.from({ length: Number(ask.get('steps') ?? 0) }, (_, at) =>
      aStep(`s${at}`, at === 1 ? `${STEP} `.repeat(6).trim() : STEP, at === 0),
    ),
  }),
);
(window as { todoCalls?: unknown[] }).todoCalls = openTodo.calls;
function OpenTodo() {
  const [shown, setShown] = useState(true);
  return (
    <div
      className="text-ink flex flex-col px-5 py-2"
      style={{ height: Number(ask.get('room') ?? 440) }}
    >
      {shown ? (
        <TodoView
          id="t1"
          from="todos"
          api={openTodo.api}
          now={{ date: '2026-12-31', time: '08:00' }}
          workspace={{
            ...{ stepsToTasks: yes, offerEdit: nothing, lastUndo: null, undo: nothing, spaces: [] },
          }}
          onClose={() => setShown(false)}
        />
      ) : (
        <p>closed</p>
      )}
    </div>
  );
}

const RECORDING_NOW: RecordingNowApi = {
  now: () => Promise.resolve({ ms: 4000, maxMs: 30_000, finishing: ask.has('finishing') }),
  end: () => Promise.resolve(),
  onChanged: () => Promise.resolve(nothing),
};
/** The closed notch while it records, as wide as its body is (`notch.rs`). */
function NotchRecords() {
  const now = useRecordingNow(RECORDING_NOW);
  return (
    <div style={{ height: 40 }}>
      {now && <RecordStrip now={now} gap={Number(ask.get('gap') ?? 220)} api={RECORDING_NOW} />}
    </div>
  );
}
function BarRecords() {
  return (
    <div className="[&_.record-bar]:h-10!">
      <RecordBar api={RECORDING_NOW} />
    </div>
  );
}
const TAKING_API: TakingApi = {
  now: () => Promise.resolve(ask.get('taking') === 'recording' ? 'recording' : 'picture'),
  onChanged: () => Promise.resolve(nothing),
};
/** As its window: 232 by 40 points. */
function Hint() {
  return (
    <div className="[&_.taking-hint]:h-10!">
      <TakingHint api={TAKING_API} />
    </div>
  );
}
const AREA_API: ChooseAreaApi = {
  start: () =>
    Promise.resolve({
      suggested: { x: 200, y: 120, width: 640, height: 360 },
      windows: [
        { x: 700, y: 80, width: 400, height: 300 },
        { x: 100, y: 60, width: 800, height: 520 },
      ],
      maxMs: 30_000,
      hint: null,
    }),
  here: () => Promise.resolve(),
  choose: (area) => {
    (window as { chosen?: unknown }).chosen = area;
    return Promise.resolve();
  },
  onElsewhere: () => Promise.resolve(nothing),
};
const Area = () => <ChooseArea api={AREA_API} />;

/** `many` todos in the whole tab, every third with a day and every fifth done in part (22K). */
function Todos() {
  const todos = Array.from({ length: Number(ask.get('many') ?? 5) }, (_, at) => ({
    ...{ id: `t${at}`, spaceId: 's1', title: `Todo number ${at}`, notes: '', doneAt: null },
    ...{ dueDate: at % 3 === 0 ? '2026-12-18' : null, dueTime: null, upNext: false },
    ...{ blocked: false, starred: at % 7 === 0, seriesId: null, position: at },
    ...{ createdAt: 0, updatedAt: 0 },
  }));
  const workspace = {
    ...{ todos, view: 'open', loading: false, error: null, lastUndo: null, sort: 'manual' },
    ...{ starredOnly: false, spaces: SPACES, activeSpace: SPACES[0], repeatBadges: new Map() },
    counts: { today: 0, overdue: 0, upcoming: 0, open: todos.length, done: 0 },
    stepCounts: new Map(todos.map(({ id }, at) => [id, { done: at % 5, total: 5 }])),
  } as unknown as Workspace;
  const api = { onChanged: never } as unknown as DataApi;
  return (
    <PanelSizeContext value={sizeFor(width)}>
      <div style={{ height: 520, overflow: 'auto' }} data-testid="scroll">
        <TodoSection
          {...{ workspace, reminders, api, onOpenTodo: nothing }}
          now={{ date: '2026-12-16', time: '08:00' }}
        />
      </div>
    </PanelSizeContext>
  );
}

const PARTS: Record<string, () => ReactNode> = {
  todos: Todos,
  tabs: Tabs,
  'findings-message': FindingsMessage,
  'todos-home': TodosHome,
  note: Notes,
  todo: OpenTodo,
  findings: Findings,
  card: Card,
  'record-notch': NotchRecords,
  'record-bar': BarRecords,
  'record-area': Area,
  taking: Hint,
  zoom: Viewer,
  prayer: PrayerPlace,
  'prayer-settings': PrayerSettings,
  'prayer-message': PrayerMessage,
  'ramadan-message': RamadanMessage,
  'ramadan-home': RamadanHome,
  'meeting-message': MeetingMessage,
  'meeting-home': MeetingHome,
};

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
  const Part = PARTS[ask.get('show') ?? ''] ?? MusicPlace;
  if (!root) return;
  createRoot(root).render(
    <div className="bg-notch" data-testid="place" style={{ width, margin: 24 }}>
      <Part />
    </div>,
  );
});
