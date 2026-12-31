import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Space } from './data';
import type { Browser } from './generated/Browser';
import type { BrowserAccess } from './generated/BrowserAccess';
import type { BrowserPage } from './generated/BrowserPage';
import type { Cut } from './generated/Cut';
import type { Finding } from './generated/Finding';
import type { FindingAction } from './generated/FindingAction';
import type { FindingInput } from './generated/FindingInput';
import type { FindingKind } from './generated/FindingKind';
import type { FindingState } from './generated/FindingState';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { Mark } from './generated/Mark';
import type { MarkKind } from './generated/MarkKind';
import type { Project } from './generated/Project';
import type { Recording } from './generated/Recording';
import type { StillShown } from './generated/StillShown';
import type { TestingSession } from './generated/TestingSession';
import type { ZoomClosed } from './generated/ZoomClosed';
import type { ZoomDrawn } from './generated/ZoomDrawn';
import type { ZoomPicture } from './generated/ZoomPicture';

export type { FindingMessage } from './generated/FindingMessage';
export type { FindingPicture } from './generated/FindingPicture';

export type {
  Browser,
  BrowserAccess,
  BrowserPage,
  Cut,
  Finding,
  FindingAction,
  FindingInput,
  FindingKind,
  FindingState,
  Mark,
  MarkKind,
  Project,
  Recording,
  StillShown,
  TestingSession,
  ZoomClosed,
  ZoomPicture,
};

/**
 * `thumb` is the small one with the marks; `plain` is without them, for the card, which draws them itself; `shared` is the one a
 * link shows.
 */
export type PictureSize = 'thumb' | 'plain' | 'shared';

/**
 * Looks closely at pictures of a finding, starting with the one at `at` (D-203). Resolves when the viewer is closed. It shows
 * them with their marks, whatever is asked.
 */
export type ZoomIn = (
  id: string,
  title: string,
  pictures: ZoomPicture[],
  at: number,
  /** Hears of every step on a picture that can be drawn on, while it is open. */
  drawn?: (drawn: ZoomDrawn) => void,
) => Promise<ZoomClosed>;

/** What the card needs (D-155). */
export interface FindingCardApi {
  get(id: string): Promise<Finding>;
  save(id: string, input: FindingInput): Promise<Finding>;
  /** Replies to what developers wrote. It reaches them at once, whatever becomes of the card. */
  reply(id: string, text: string): Promise<Finding>;
  /** Throws a draft away for good. */
  discard(id: string): Promise<void>;
  /** One of its pictures, by the id of the picture, as a `data:` address. */
  picture(pictureId: string, size: PictureSize): Promise<string>;
  /**
   * One more picture, from a part of the screen the person chooses: the card steps aside meanwhile. It is kept at once.
   * `removed` are the pictures that were removed on the card and not saved yet: they make room when there is none.
   * Rejects with a `CaptureErrorCode`.
   */
  takePicture(id: string, removed: readonly string[]): Promise<Finding>;
  /** The same from a file, a drop or the clipboard. */
  addPicture(id: string, file: Blob, removed: readonly string[]): Promise<Finding>;
  /**
   * A recording of a part of the screen (D-204), as `takePicture`. One the finding has already is taken anew: another takes
   * its place.
   */
  takeRecording(id: string, removed: readonly string[]): Promise<Finding>;
  /** The file of a recording, by its version, to play it. */
  recording(id: string, version: string): Promise<Blob>;
  /** Cuts it. What is cut away is gone for good, and its picture is the first frame of what is left. */
  cutRecording(id: string, version: string, cut: Cut): Promise<Finding>;
  /** Removes it for good; its picture stays. */
  removeRecording(id: string, version: string): Promise<Finding>;
  projects(): Promise<Project[]>;
  createProject(spaceId: string, name: string): Promise<Project>;
  spaces(): Promise<Space[]>;
  /** The testing session that put a new finding where it is, or the end of the last one (D-190). */
  testing(): Promise<TestingSession | null>;
  /** What live links still show of it that was covered or removed here. */
  uncovered(id: string): Promise<StillShown>;
  /** "Update link" for every link that shows this finding. */
  updateLinks(id: string): Promise<void>;
  /** Makes the window high enough for so many lines of "Expected" after its first, and for the notice when it is there. */
  makeRoom(id: string, moreLines: number, notice: boolean): Promise<void>;
  zoom: ZoomIn;
  /** Closes the card. With `saved` the notch says so for a moment, with Undo. */
  close(id: string, saved?: { title: string; detail: string }): Promise<void>;
  /** Another picture is about to be taken: keep what is here and close. */
  onLeave(callback: () => void): Promise<() => void>;
  openPermission(): Promise<void>;
  /** The page a browser shows. macOS asks the person first when it never did (D-160). */
  browserPage(browser: Browser): Promise<BrowserPage>;
  /** System Settings, where the answer about a browser can be changed. */
  openAutomation(): Promise<void>;
}

/** What the Findings tab needs. */
export interface FindingsApi {
  /** Whether there is any finding in any Space. */
  any(): Promise<boolean>;
  get(id: string): Promise<Finding>;
  list(spaceId: string): Promise<Finding[]>;
  act(id: string, action: FindingAction): Promise<Finding>;
  /** The same for several; those that moved on meanwhile are left out. Resolves with the ones that changed. */
  actAll(ids: string[], action: FindingAction): Promise<string[]>;
  /** Marks one as urgent, or not any more. */
  setUrgent(id: string, urgent: boolean): Promise<Finding>;
  /** Replies to what developers wrote. It reaches them at once. */
  reply(id: string, text: string): Promise<Finding>;
  /** The person looks at the findings: what developers answered is asked for soon. */
  look(): Promise<void>;
  /**
   * Takes a picture of how one of its pictures looks now, as it would be shown; `null` for a finding that has none. It is
   * stored only when the finding is returned with it. Rejects with a `CaptureErrorCode`.
   */
  retake(id: string, picture: string | null): Promise<string>;
  zoom: ZoomIn;
  /** Still wrong. What `retake` took for these pictures takes their place. */
  giveBack(id: string, note: string, retaken: readonly (string | null)[]): Promise<Finding>;
  /** A click on the message about what is ready to check, with one of those findings. */
  onReady(callback: (id: string | null) => void): Promise<() => void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<Finding>;
  /** One picture, by its own id. */
  picture(pictureId: string, size: PictureSize): Promise<string>;
  projects(): Promise<Project[]>;
  /** A new project, or the one of this name that is there. */
  createProject(spaceId: string, name: string): Promise<Project>;
  renameProject(id: string, name: string): Promise<Project>;
  removeProject(id: string): Promise<void>;
  /** The testing session that is on, or the end of the last one until `closeTesting` (D-190). */
  testing(): Promise<TestingSession | null>;
  /** From now on new findings go there. */
  startTesting(spaceId: string, projectId: string | null): Promise<TestingSession>;
  /** Ends it. Resolves with what it found, or `null` when that was nothing. */
  finishTesting(): Promise<TestingSession | null>;
  closeTesting(): Promise<void>;
  /** The menu bar opened the panel for a session: `true` to choose where one goes, `false` for the end of one. */
  onTesting(callback: (choose: boolean) => void): Promise<() => void>;
  /** Takes a picture of a part of the screen for a new finding. */
  capture(): Promise<void>;
  /** Records a part of the screen for a new finding. */
  record(): Promise<void>;
  /** Opens the card of a finding, or of a new one without a picture. */
  openCard(id?: string): Promise<void>;
  /** Makes a draft with a picture from a file, a drop or the clipboard. */
  addPicture(file: Blob): Promise<Finding>;
  copy(text: string): Promise<boolean>;
  /** Copies a text with a live link under it. The page never sees the link. */
  copyWithLink(shareId: string, text: string): Promise<boolean>;
  /** Opens a web address in the browser. */
  openPage(address: string): Promise<void>;
  /** System Settings, where macOS allows Pewit to take pictures. */
  openPermission(): Promise<void>;
  onChanged(callback: (change: ItemsChanged) => void): Promise<() => void>;
}

const PNG_START = 0x89;

/** The bytes as a `data:` address: the page may show no other kind of picture (the CSP). */
export function asAddress(bytes: ArrayBuffer): Promise<string> {
  const type = new Uint8Array(bytes)[0] === PNG_START ? 'image/png' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(new Blob([bytes], { type }));
  });
}

/** A picture as a `data:` address. */
export const findingPicture = async (id: string, size: PictureSize) =>
  asAddress(await invoke<ArrayBuffer>('findings_picture', { id, size }));
const projects = () => invoke<Project[]>('projects_list');
const createProject = (spaceId: string, name: string) =>
  invoke<Project>('projects_create', { spaceId, name });
const testing = () => invoke<TestingSession | null>('testing_get');

const reply = (id: string, text: string) => invoke<Finding>('findings_reply', { id, text });

const zoom: ZoomIn = (id, title, pictures, at, drawn) =>
  invoke<ZoomClosed>('zoom_look', { id, title, pictures, at, drawn: new Channel(drawn) });

export const tauriFindingCardApi: FindingCardApi = {
  get: (id) => invoke<Finding>('findings_get', { id }),
  save: (id, input) => invoke<Finding>('findings_save', { id, input }),
  reply,
  discard: async (id) => {
    await invoke('findings_discard', { id });
  },
  picture: findingPicture,
  takePicture: (id, removed) => invoke<Finding>('finding_picture_take', { id, removed }),
  addPicture: async (id, file, removed) =>
    invoke<Finding>('finding_picture_add', new Uint8Array(await file.arrayBuffer()), {
      headers: { finding: id, removed: removed.join(',') },
    }),
  takeRecording: (id, removed) => invoke<Finding>('finding_recording_take', { id, removed }),
  recording: async (id, version) =>
    new Blob([await invoke<ArrayBuffer>('findings_recording', { id, version })], {
      type: 'video/mp4',
    }),
  cutRecording: (id, version, cut) =>
    invoke<Finding>('findings_cut_recording', { id, version, cut }),
  removeRecording: (id, version) => invoke<Finding>('findings_remove_recording', { id, version }),
  projects,
  createProject,
  testing,
  spaces: () => invoke<Space[]>('spaces_list', { includeArchived: false }),
  uncovered: (id) => invoke<StillShown>('share_uncovered', { findingId: id }),
  updateLinks: async (id) => {
    await invoke('share_update_finding', { findingId: id });
  },
  makeRoom: async (id, moreLines, notice) => {
    await invoke('finding_card_room', { id, moreLines, notice });
  },
  zoom,
  close: async (id, saved) => {
    await invoke('finding_card_close', {
      id,
      title: saved?.title ?? null,
      detail: saved?.detail ?? null,
    });
  },
  onLeave: (callback) => listen('finding://leave', () => callback()),
  openPermission: async () => {
    await invoke('open_screen_recording_settings');
  },
  browserPage: (browser) => invoke<BrowserPage>('finding_browser_page', { browser }),
  openAutomation: async () => {
    await invoke('open_automation_settings');
  },
};

/**
 * The api of a card that was made while its picture was still being taken: the finding is read as soon as it is stored. The
 * event is listened to before the first look, so it cannot be missed in between.
 */
export const waitingFindingCardApi: FindingCardApi = {
  ...tauriFindingCardApi,
  get: async (id) => {
    let arrived = () => {};
    const stored = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const stop = await listen('finding://stored', () => arrived());
    try {
      return await tauriFindingCardApi.get(id).catch(async () => {
        await stored;
        return tauriFindingCardApi.get(id);
      });
    } finally {
      stop();
    }
  },
};

export const tauriFindingsApi: FindingsApi = {
  any: () => invoke<boolean>('findings_any'),
  get: (id) => invoke<Finding>('findings_get', { id }),
  list: (spaceId) => invoke<Finding[]>('findings_list', { spaceId }),
  act: (id, action) => invoke<Finding>('findings_act', { id, action }),
  actAll: (ids, action) => invoke<string[]>('findings_act_all', { ids, action }),
  setUrgent: (id, urgent) => invoke<Finding>('findings_set_urgent', { id, urgent }),
  reply,
  look: async () => {
    await invoke('findings_look');
  },
  retake: async (id, picture) =>
    asAddress(await invoke<ArrayBuffer>('finding_retake', { id, picture })),
  zoom,
  giveBack: (id, note, retaken) => invoke<Finding>('finding_return', { id, note, retaken }),
  onReady: (callback) =>
    listen<string | null>('findings://ready', (event) => callback(event.payload)),
  remove: async (id) => {
    await invoke('findings_delete', { id });
  },
  restore: (id) => invoke<Finding>('findings_restore', { id }),
  picture: findingPicture,
  projects,
  createProject,
  testing,
  startTesting: (spaceId, projectId) =>
    invoke<TestingSession>('testing_start', { spaceId, projectId }),
  finishTesting: () => invoke<TestingSession | null>('testing_finish'),
  closeTesting: async () => {
    await invoke('testing_close');
  },
  onTesting: (callback) =>
    listen<boolean>('findings://testing', (event) => callback(event.payload)),
  renameProject: (id, name) => invoke<Project>('projects_rename', { id, name }),
  removeProject: async (id) => {
    await invoke('projects_delete', { id });
  },
  capture: async () => {
    await invoke('finding_capture');
  },
  record: async () => {
    await invoke('finding_capture_recording');
  },
  openCard: async (id) => {
    await invoke('finding_card_open', { id: id ?? null });
  },
  addPicture: async (file) =>
    invoke<Finding>('finding_add_picture', new Uint8Array(await file.arrayBuffer())),
  copy: (value) => invoke<boolean>('copy_text', { value }),
  copyWithLink: (id, text) => invoke<boolean>('share_copy_with_text', { id, text }),
  openPage: async (link) => {
    await invoke('open_link', { link });
  },
  openPermission: tauriFindingCardApi.openPermission,
  onChanged: (callback) =>
    listen<ItemsChanged>('items:changed', (event) => callback(event.payload)),
};
