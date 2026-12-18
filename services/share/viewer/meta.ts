// The line under the title: when the doc was last shared and how long it takes to read (Phase 12B).

/** Words a minute for an adult reading on a screen. */
const WORDS_PER_MINUTE = 200;
/** Characters a minute for Chinese, Japanese and Korean, which have no spaces between words. */
const CHARACTERS_PER_MINUTE = 400;

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** Whole minutes to read `text`, never less than one. */
export function readingMinutes(text: string): number {
  const characters = text.match(CJK)?.length ?? 0;
  const words = text.replace(CJK, ' ').match(WORD)?.length ?? 0;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE + characters / CHARACTERS_PER_MINUTE));
}

/** What the line says, in the page's language. */
export interface MetaStrings {
  updated: (date: string) => string;
  readTime: (minutes: number) => string;
}

/** The line under the title, or null when there is nothing true to say. */
export function metaLine(
  sharedAt: number,
  text: string,
  strings: MetaStrings,
  language: string,
): HTMLElement | null {
  const line = document.createElement('p');
  line.className = 'meta';
  const parts: Node[] = [];
  const when = new Date(sharedAt);
  // Not a date a person could have shared on (zero, negative, or past what a Date can hold).
  if (sharedAt > 0 && !Number.isNaN(when.getTime())) {
    const time = document.createElement('time');
    time.dateTime = when.toISOString();
    time.textContent = strings.updated(
      new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(when),
    );
    parts.push(time);
  }
  if (text.trim() !== '')
    parts.push(document.createTextNode(strings.readTime(readingMinutes(text))));
  parts.forEach((part, index) => {
    if (index > 0) line.append(' · ');
    line.append(part);
  });
  return parts.length === 0 ? null : line;
}
