import { vi } from 'vitest';
import type { Space } from '@/lib/ipc/data';
import type {
  Finding,
  FindingMessage,
  FindingAction,
  FindingPicture,
  FindingsApi,
  Project,
  TestingSession,
} from '@/lib/ipc/findings';

export const aFinding = (patch: Partial<Finding> = {}): Finding => ({
  id: 'f1',
  spaceId: 'work',
  projectId: null,
  kind: 'issue',
  title: 'The total is wrong',
  expected: '',
  app: 'Safari',
  address: '',
  pageTitle: '',
  system: '',
  state: 'open',
  round: 1,
  urgent: false,
  markedBy: null,
  markedAt: null,
  returnNote: '',
  talk: [],
  waiting: false,
  pictures: [],
  createdAt: Date.UTC(2026, 11, 26),
  updatedAt: 0,
  doneAt: null,
  ...patch,
});

/** What a developer asked, or with `kind` something else. */
export const aMessage = (patch: Partial<FindingMessage> = {}): FindingMessage => ({
  id: 'm1',
  from: 'developer',
  kind: 'question',
  by: 'Dina',
  text: 'Which card?',
  round: 1,
  at: Date.UTC(2026, 11, 27, 3, 0),
  ...patch,
});

export const aPicture = (patch: Partial<FindingPicture> = {}): FindingPicture => ({
  id: 'p1',
  width: 800,
  height: 400,
  marks: [],
  original: 'original.png',
  version: 'v1',
  path: '~/Pewit/findings/f1/shared.jpg',
  recording: null,
  ...patch,
});

export const aProject = (id: string, name: string, spaceId = 'work'): Project => ({
  id,
  spaceId,
  name,
  createdAt: 0,
  updatedAt: 0,
});

/** A testing session that is on. */
export const aSession = (patch: Partial<TestingSession> = {}): TestingSession => ({
  spaceId: 'work',
  spaceName: 'Work',
  projectId: 'p1',
  projectName: 'New checkout',
  startedAt: Date.UTC(2026, 11, 30),
  endedAt: null,
  findings: 7,
  urgent: 2,
  drafts: 1,
  ...patch,
});

export const aSpace = (id: string, name: string): Space => ({
  id,
  name,
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
});

/** Everything a view of findings can ask for; nothing is stored. */
export const aFindingsApi = <T extends Partial<FindingsApi>>(over: T) => ({
  any: vi.fn(() => Promise.resolve(true)),
  get: vi.fn((id: string) => Promise.resolve(aFinding({ id }))),
  list: vi.fn(() => Promise.resolve<Finding[]>([])),
  act: vi.fn((_id: string, action: FindingAction) =>
    Promise.resolve(aFinding({ state: action.do === 'close' ? 'done' : 'open' })),
  ),
  actAll: vi.fn((ids: string[]) => Promise.resolve(ids)),
  setUrgent: vi.fn((id: string, urgent: boolean) => Promise.resolve(aFinding({ id, urgent }))),
  look: vi.fn(() => Promise.resolve()),
  zoom: vi.fn<FindingsApi['zoom']>((_id, _title, _pictures, at) =>
    Promise.resolve({ at, back: true }),
  ),
  retake: vi.fn(() => Promise.resolve('data:image/jpeg;base64,BB')),
  giveBack: vi.fn((id: string) => Promise.resolve(aFinding({ id, round: 2 }))),
  onReady: vi.fn(() => Promise.resolve(() => {})),
  remove: vi.fn(() => Promise.resolve()),
  restore: vi.fn(() => Promise.resolve(aFinding())),
  picture: vi.fn(() => Promise.resolve('data:image/jpeg;base64,AA')),
  projects: vi.fn(() => Promise.resolve<Project[]>([])),
  createProject: vi.fn((spaceId: string, name: string) =>
    Promise.resolve(aProject('p9', name, spaceId)),
  ),
  testing: vi.fn(() => Promise.resolve<TestingSession | null>(null)),
  startTesting: vi.fn<FindingsApi['startTesting']>(() =>
    Promise.resolve(aSession({ findings: 0, urgent: 0, drafts: 0 })),
  ),
  finishTesting: vi.fn<FindingsApi['finishTesting']>(() => Promise.resolve(null)),
  closeTesting: vi.fn(() => Promise.resolve()),
  onTesting: vi.fn<FindingsApi['onTesting']>(() => Promise.resolve(() => {})),
  renameProject: vi.fn((id: string, name: string) => Promise.resolve(aProject(id, name))),
  removeProject: vi.fn(() => Promise.resolve()),
  capture: vi.fn(() => Promise.resolve()),
  record: vi.fn(() => Promise.resolve()),
  openCard: vi.fn(() => Promise.resolve()),
  addPicture: vi.fn(() => Promise.resolve(aFinding({ id: 'new', state: 'draft' }))),
  reply: vi.fn(() => Promise.resolve(aFinding())),
  copy: vi.fn<FindingsApi['copy']>(() => Promise.resolve(true)),
  copyWithLink: vi.fn<FindingsApi['copyWithLink']>(() => Promise.resolve(true)),
  openPage: vi.fn(() => Promise.resolve()),
  openPermission: vi.fn(() => Promise.resolve()),
  onChanged: vi.fn(() => Promise.resolve(() => {})),
  ...over,
});
