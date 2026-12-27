import type { PrayerPlace } from '@/lib/ipc/prayer';

/** How many cities a search shows. */
export const MOST_PLACES = 8;

/** What people call a city that is listed under another name. */
const ALSO: Record<string, string> = {
  solo: 'surakarta',
  jogja: 'yogyakarta',
  jogjakarta: 'yogyakarta',
};

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The name without what kind of place it is. */
const bare = (place: PrayerPlace) => plain(place.name).replace(/^(kab|kota) /, '');

/**
 * The cities that match every word typed, in their name or province. One whose name is what was typed comes first, then
 * those that begin with it, then those with every word in the name; a city comes before the regency of the same name.
 */
export function searchPlaces(
  places: readonly PrayerPlace[],
  query: string,
  most: number = MOST_PLACES,
): PrayerPlace[] {
  const typed = plain(query);
  if (!typed) return [];
  const search = (text: string) => {
    const words = text.split(' ');
    const name = text.replace(/^(kab|kota) /, '');
    const rank = (place: PrayerPlace) => {
      const own = bare(place);
      const whole = plain(place.name);
      const inName = words.every((word) => whole.includes(word));
      const nearness = own === name ? 0 : own.startsWith(name) ? 2 : inName ? 4 : 6;
      return nearness + (place.name.startsWith('Kota') ? 0 : 1);
    };
    return places
      .filter((place) => {
        const text = `${plain(place.name)} ${plain(place.province)}`;
        return words.every((word) => text.includes(word));
      })
      .map((place) => ({ place, rank: rank(place) }))
      .sort((a, b) => a.rank - b.rank || a.place.name.localeCompare(b.place.name, 'id'))
      .map(({ place }) => place);
  };
  const other = ALSO[typed];
  const found = other ? [...search(other), ...search(typed)] : search(typed);
  return [...new Set(found)].slice(0, most);
}
