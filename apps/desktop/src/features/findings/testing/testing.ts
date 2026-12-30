import type { TFunction } from 'i18next';
import type { TestingSession } from '@/lib/ipc/findings';

/** Whether new findings go where the session says. */
export const isOn = (session: TestingSession | null): session is TestingSession =>
  session !== null && session.endedAt === null;

/** What the session is about: its project, or its Space when it has none. */
export const nameOf = (session: TestingSession) => session.projectName ?? session.spaceName;

/** Its name in the tab of Space `spaceId`: with its own Space when that is another one. */
export const placeOf = (session: TestingSession, spaceId: string | null) =>
  session.projectName !== null && session.spaceId !== spaceId
    ? `${session.spaceName} / ${session.projectName}`
    : nameOf(session);

/** "Testing Checkout baru, 7". */
export const onText = (session: TestingSession, place: string, t: TFunction) =>
  session.findings > 0
    ? t('findings.testing.onWith', { place, found: session.findings })
    : t('findings.testing.on', { place });

/** "Finished testing Checkout baru: 7 findings, 2 urgent, 1 draft to finish". */
export function endText(session: TestingSession, place: string, t: TFunction): string {
  const parts = [
    session.findings > 0 && t('findings.testing.found', { count: session.findings }),
    session.urgent > 0 && t('findings.summary.urgent', { count: session.urgent }),
    session.drafts > 0 && t('findings.testing.drafts', { count: session.drafts }),
  ].filter(Boolean);
  return t('findings.testing.over', { place, parts: parts.join(', ') });
}
