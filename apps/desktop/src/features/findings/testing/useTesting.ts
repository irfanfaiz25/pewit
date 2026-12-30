import { useCallback, useState } from 'react';
import type { FindingsApi, Project, TestingSession } from '@/lib/ipc/findings';

/** The testing session in the tab (21I, D-190), and choosing where one goes. */
export interface Testing {
  /** The one that is on, or the end of the last one until it is put away. */
  session: TestingSession | null;
  /** The person is choosing where the next findings go. */
  choosing: boolean;
  choose: () => void;
  cancel: () => void;
  start: (spaceId: string, projectId: string | null) => Promise<boolean>;
  finish: () => void;
  /** Puts the end away. */
  close: () => void;
  /** Makes (or finds) the project of this name. */
  createProject: (spaceId: string, name: string) => Promise<Project | null>;
}

/**
 * The actions of a testing session. `useFindings` reads the session with its list, because every finding changes its
 * number; `run` says there what went wrong.
 */
export function useTesting(
  api: FindingsApi,
  session: TestingSession | null,
  setSession: (session: TestingSession | null) => void,
  run: (work: Promise<unknown>) => Promise<boolean>,
): Testing {
  const [choosing, setChoosing] = useState(false);
  return {
    session,
    choosing,
    choose: useCallback(() => setChoosing(true), []),
    cancel: useCallback(() => setChoosing(false), []),
    start: useCallback(
      (spaceId, projectId) =>
        run(
          api.startTesting(spaceId, projectId).then((started) => {
            setSession(started);
            setChoosing(false);
          }),
        ),
      [api, run, setSession],
    ),
    finish: useCallback(
      () => void run(api.finishTesting().then(setSession)),
      [api, run, setSession],
    ),
    close: useCallback(
      () => void run(api.closeTesting().then(() => setSession(null))),
      [api, run, setSession],
    ),
    createProject: useCallback(
      async (spaceId, name) => {
        let made: Project | null = null;
        await run(api.createProject(spaceId, name).then((project) => (made = project)));
        return made;
      },
      [api, run],
    ),
  };
}
