import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PrayerPlace } from '@/lib/ipc/prayer';
import { MOST_PLACES, searchPlaces } from './places';

/** The list the app ships with. */
const listed = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src-tauri/src/domain/prayer/places.json'), 'utf8'),
) as Record<string, [string, string][]>;
const places: PrayerPlace[] = Object.entries(listed).flatMap(([province, rows]) =>
  rows.map(([id, name]) => ({ id, name, province, zone: 'WIB' as const })),
);
const names = (query: string) => searchPlaces(places, query).map((place) => place.name);

describe('searchPlaces', () => {
  it('finds nothing for nothing', () => {
    expect(names('')).toEqual([]);
    expect(names('  .')).toEqual([]);
    expect(names('atlantis')).toEqual([]);
  });

  it('puts the city before the regency, and both before the longer names', () => {
    expect(names('bandung')).toEqual(['Kota Bandung', 'Kab. Bandung', 'Kab. Bandung Barat']);
    expect(names('BANDUNG')[0]).toBe('Kota Bandung');
    expect(names('kab bandung')[0]).toBe('Kab. Bandung');
  });

  it('finds words in any order, without dots and dashes, and by province', () => {
    // The two others are in Jawa Barat.
    expect(names('barat bandung')).toEqual(['Kab. Bandung Barat', 'Kota Bandung', 'Kab. Bandung']);
    expect(names('bau bau')).toEqual(['Kota Bau-Bau']);
    expect(names('jakarta')).toContain('Kota Jakarta');
    expect(names('bali')).toContain('Kota Denpasar');
  });

  it('knows Solo and Jogja by the names people use', () => {
    expect(names('solo')[0]).toBe('Kota Surakarta');
    expect(names('solo')).toContain('Kota Solok');
    expect(names('Jogja')[0]).toBe('Kota Yogyakarta');
  });

  it('shows a few only', () => {
    expect(names('a')).toHaveLength(MOST_PLACES);
  });
});
