/** Small, pure helpers for the Usage views (Phase 17D): numbers, budgets and times as people read them. */

/** Whether the short English forms ("12.4k", "3 h 5 min") are what this language's readers use. */
const isEnglish = (language: string) => language.toLowerCase().startsWith('en');

/** "950", "12.4k", "3.2M", "1.1B" ("12,4 rb" in Indonesian): tokens are big numbers, three digits are enough. */
export function formatTokens(value: number, language = 'en'): string {
  const n = Math.max(0, Math.round(value));
  if (!isEnglish(language)) {
    return new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumSignificantDigits: 3,
    }).format(n);
  }
  if (n < 1000) return String(n);
  const units: [number, string][] = [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ];
  for (const [size, suffix] of units) {
    if (n >= size) {
      const scaled = n / size;
      const text = scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1).replace(/\.0$/, '');
      return `${text}${suffix}`;
    }
  }
  return String(n);
}

/**
 * What a person types for a budget: "500000", "500k", "1.5M", "2 000 000". Returns the tokens, 0 for empty
 * ("no budget"), or null when it is not a number (the field says so).
 */
export function parseTokens(text: string): number | null {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[\s,_]/g, '');
  if (clean === '') return 0;
  const match = /^(\d+(?:\.\d+)?)([kmb]?)$/.exec(clean);
  if (!match) return null;
  const scale = { '': 1, k: 1e3, m: 1e6, b: 1e9 }[match[2] as '' | 'k' | 'm' | 'b'];
  const value = Math.round(Number(match[1]) * scale);
  return Number.isSafeInteger(value) ? value : null;
}

export type WindowLevel = 'none' | 'ok' | 'warn' | 'over';

export interface WindowShare {
  /** 0 to 1, for the ring; 0 when there is no budget. */
  fraction: number;
  /** none: no budget set; warn: 80% or more (the heads-up); over: 100% or more. */
  level: WindowLevel;
  percent: number;
}

/** How much of a budget a window has used. A budget of 0 means none was set. */
export function windowShare(used: number, budget: number): WindowShare {
  if (budget <= 0) return { fraction: 0, level: 'none', percent: 0 };
  const ratio = Math.max(0, used) / budget;
  const level: WindowLevel = ratio >= 1 ? 'over' : ratio >= 0.8 ? 'warn' : 'ok';
  return { fraction: Math.min(1, ratio), level, percent: Math.round(ratio * 100) };
}

/** The same thresholds for a percentage the plan itself reports (Claude Code's own limit). */
export function percentShare(percent: number): WindowShare {
  const clean = Number.isFinite(percent) ? Math.max(0, percent) : 0;
  const level: WindowLevel = clean >= 100 ? 'over' : clean >= 80 ? 'warn' : 'ok';
  return { fraction: Math.min(1, clean / 100), level, percent: Math.round(clean) };
}

/** "5 min ago", "2 hours ago", "yesterday", in the person's language. */
export function timeAgo(at: number, now: number, locale: string): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const seconds = Math.round((at - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return format.format(0, 'second');
  if (abs < 3600) return format.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return format.format(Math.round(seconds / 3600), 'hour');
  return format.format(Math.round(seconds / 86400), 'day');
}

/** The start of the person's local day, in ms. */
export function startOfDay(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

type DurationUnit = 'second' | 'minute' | 'hour' | 'day';
const SHORT: Record<DurationUnit, string> = { second: 's', minute: 'min', hour: 'h', day: 'd' };

/** "5 min", or "5 menit" in a language whose short unit names are not clear ("hr" is a day in Indonesian). */
function unit(value: number, name: DurationUnit, language: string): string {
  if (isEnglish(language)) return `${value} ${SHORT[name]}`;
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: name,
    unitDisplay: 'long',
  }).format(value);
}

/** A duration: "42 s", "1 h 5 min", "6 d 4 h", or "1 jam 5 menit". */
export function formatDuration(ms: number, language = 'en'): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return unit(total, 'second', language);
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return unit(minutes, 'minute', language);
  const hours = Math.floor(minutes / 60);
  const pair = (value: number, name: DurationUnit, rest: number, restName: DurationUnit) =>
    rest === 0
      ? unit(value, name, language)
      : `${unit(value, name, language)} ${unit(rest, restName, language)}`;
  // From a day on, days and hours: a 7 day limit resets in "6 d 4 h", not in "148 h 12 min".
  return hours >= 24
    ? pair(Math.floor(hours / 24), 'day', hours % 24, 'hour')
    : pair(hours, 'hour', minutes % 60, 'minute');
}

/** A running clock: "42 s", "2 min 14 s", "1 h 5 min" (seconds only while they matter). */
export function formatElapsed(ms: number, language = 'en'): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  if (minutes < 1 || minutes >= 60) return formatDuration(total * 1000, language);
  // Two digits, so the words after it do not move every ten seconds.
  const rest = unit(total % 60, 'second', language).replace(/^\d\b/, '0$&');
  return `${unit(minutes, 'minute', language)} ${rest}`;
}

export type GaugeTone = 'none' | 'ok' | 'watch' | 'high' | 'max';

/**
 * The colour step of a ring: green under half used, yellow to 75%, orange to 90%, red from there. No budget (nothing to
 * measure against) has no colour.
 */
export function gaugeTone(percent: number, level: WindowLevel): GaugeTone {
  if (level === 'none') return 'none';
  if (percent >= 90) return 'max';
  if (percent >= 75) return 'high';
  if (percent >= 50) return 'watch';
  return 'ok';
}
