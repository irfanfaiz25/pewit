/** A length as a player shows it: "0:12". */
export function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The length of a recording, to the nearest second and never "0:00". */
export const lengthOf = (ms: number): string => clock(Math.max(1, Math.round(ms / 1000)) * 1000);
