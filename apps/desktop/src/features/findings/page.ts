import type { Browser, BrowserAccess, Finding } from '@/lib/ipc/findings';

/** The browsers that say which page they show, by the name people know. */
export const BROWSER_NAME: Record<Browser, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  brave: 'Brave',
  arc: 'Arc',
  dia: 'Dia',
  safari: 'Safari',
};

/** A browser whose page was not read because the person did not allow it, or was never asked (D-160). */
export interface PageOffer {
  browser: Browser;
  access: Extract<BrowserAccess, 'ask' | 'denied'>;
}

/** The offer in the address of a card (`&browser=dia&access=ask`), or none. */
export function offerFrom(params: URLSearchParams): PageOffer | null {
  const browser = params.get('browser') ?? '';
  const access = params.get('access');
  if (!Object.hasOwn(BROWSER_NAME, browser)) return null;
  return access === 'ask' || access === 'denied' ? { browser: browser as Browser, access } : null;
}

/** Whether an address can be opened in the browser. What a person typed can be anything. */
export const canOpen = (address: string) => /^https?:\/\/[^\s/]/i.test(address);

/** An address for a list: without what is the same for all of them. */
export const shortAddress = (address: string) =>
  address.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

/** The title of the page and the system on one line; empty when there is neither. */
export const detailsOf = (seen: Pick<Finding, 'pageTitle' | 'system'>) =>
  [seen.pageTitle, seen.system].filter(Boolean).join(' · ');

/** Why a card opens without the picture that was asked for. */
export type ShotProblem = 'permission' | 'picture' | 'recording';
const PROBLEMS: readonly string[] = ['permission', 'picture', 'recording'] satisfies ShotProblem[];
const isProblem = (word: string): word is ShotProblem => PROBLEMS.includes(word);

export const problemFrom = (word: string | null): ShotProblem | null =>
  word !== null && isProblem(word) ? word : null;
