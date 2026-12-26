import type { Space } from '@/lib/ipc/data';
import type { Finding, FindingPicture, Project } from '@/lib/ipc/findings';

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
  markedBy: null,
  markedAt: null,
  returnNote: '',
  picture: null,
  createdAt: Date.UTC(2026, 11, 26),
  updatedAt: 0,
  doneAt: null,
  ...patch,
});

export const aPicture = (patch: Partial<FindingPicture> = {}): FindingPicture => ({
  width: 800,
  height: 400,
  marks: [],
  version: 'v1',
  path: '~/Pewit/findings/f1/shared.jpg',
  ...patch,
});

export const aProject = (id: string, name: string, spaceId = 'work'): Project => ({
  id,
  spaceId,
  name,
  createdAt: 0,
  updatedAt: 0,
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
