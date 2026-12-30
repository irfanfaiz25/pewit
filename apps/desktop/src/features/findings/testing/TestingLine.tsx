import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import { useEscape } from '@/lib/useEscape';
import type { Space } from '@/lib/ipc/data';
import type { Project, TestingSession } from '@/lib/ipc/findings';
import { ProjectChoice } from '../card/ProjectChoice';
import { endText, isOn, onText, placeOf } from './testing';
import type { Testing } from './useTesting';

interface Place {
  spaceId: string;
  projectId: string | null;
}

interface TestingLineProps {
  testing: Testing;
  spaces: Space[];
  /** Those of every Space. */
  projects: Project[];
  /** Where the newest finding of the Space on show is: what a session starts with. */
  usual: Place | null;
  /** The Space on show. */
  spaceId: string | null;
  /** The Share menu for what the session found. */
  shareOf: (session: TestingSession) => ReactNode;
  onCopySummary: (session: TestingSession) => void;
  /** The line changed or went because of a button in it, which had the keyboard. */
  onLeft: () => void;
}

/** What the tab says about testing: where to start, that it is on, or what it found (D-190). Nothing most of the time. */
export function TestingLine(props: TestingLineProps) {
  const { testing, spaceId, onLeft } = props;
  const { t } = useTranslation();
  const { session } = testing;
  if (testing.choosing && props.usual) return <StartLine {...props} usual={props.usual} />;
  if (session === null) return null;
  if (!isOn(session)) return <EndLine {...props} session={session} />;
  return (
    <ActionLine
      className="mb-2"
      actions={[
        {
          label: t('findings.testing.finish'),
          onSelect: () => {
            testing.finish();
            onLeft();
          },
        },
      ]}
    >
      <span className="text-ink font-medium tabular-nums">
        {onText(session, placeOf(session, spaceId), t)}
      </span>
    </ActionLine>
  );
}

/** Asks once where the next findings go. The usual place is chosen already, so Enter starts. */
function StartLine({
  testing,
  spaces,
  projects,
  usual,
  onLeft,
}: TestingLineProps & { usual: Place }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<Place | null>(null);
  const [starting, setStarting] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current?.focus(), []);
  const place = chosen ?? usual;
  const { cancel } = testing;
  const giveUp = useCallback(() => {
    cancel();
    onLeft();
  }, [cancel, onLeft]);
  // Esc in the menu or in the name of a new project stays there.
  const line = useRef<HTMLDivElement>(null);
  useEscape(line, giveUp);
  return (
    <div
      ref={line}
      role="group"
      aria-label={t('findings.testing.where')}
      className="bg-card mb-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3.5 py-1.5"
    >
      <p className="text-ink-2 text-[12px]">{t('findings.testing.where')}</p>
      <ProjectChoice
        spaces={spaces}
        projects={projects}
        spaceId={place.spaceId}
        projectId={place.projectId}
        onChoose={(spaceId, projectId) => {
          setChosen({ spaceId, projectId });
          start.current?.focus();
        }}
        onCreate={async (spaceId, name) => {
          const project = await testing.createProject(spaceId, name);
          if (!project) return false;
          setChosen({ spaceId, projectId: project.id });
          start.current?.focus();
          return true;
        }}
      />
      <div className="ml-auto flex items-center gap-3">
        <PillButton
          ref={start}
          size="sm"
          tone="ember"
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            if (await testing.start(place.spaceId, place.projectId)) onLeft();
            else setStarting(false);
          }}
        >
          {t('findings.testing.go')}
        </PillButton>
        <button
          type="button"
          onClick={giveUp}
          className="text-ink-2 hover:text-ink h-7 text-[12px]"
        >
          {t('findings.cancel')}
        </button>
      </div>
    </div>
  );
}

/** What the session found, with what usually comes next: a link, or a summary for a chat. */
function EndLine({
  testing,
  session,
  spaceId,
  shareOf,
  onCopySummary,
  onLeft,
}: TestingLineProps & { session: TestingSession }) {
  const { t } = useTranslation();
  return (
    <div className="bg-card mb-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl py-1.5 pr-2 pl-3.5 text-[12px]">
      <p role="status" className="min-w-0 flex-[1_1_240px] tabular-nums">
        {endText(session, placeOf(session, spaceId), t)}
      </p>
      <div className="ml-auto flex items-center gap-2">
        {/* Drafts are nobody else's business yet. */}
        {session.findings > 0 && (
          <>
            {shareOf(session)}
            <button
              type="button"
              onClick={() => onCopySummary(session)}
              className="text-clay-text h-7 font-semibold"
            >
              {t('findings.summary.copy')}
            </button>
          </>
        )}
        <IconButton
          icon="close"
          label={t('findings.testing.close')}
          onClick={() => {
            testing.close();
            onLeft();
          }}
        />
      </div>
    </div>
  );
}
