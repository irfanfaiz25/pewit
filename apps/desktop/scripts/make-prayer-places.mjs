/**
 * Makes the list of places for prayer times (`src-tauri/src/domain/prayer/places.json`): id, name and province of every
 * place myQuran knows, grouped by province. Run by hand when myQuran changes its list; the app never runs it.
 *
 *   node apps/desktop/scripts/make-prayer-places.mjs
 *
 * The list of v3 has the ids Pewit uses but no provinces. Those are read from one month of each place: from v2, which
 * allows 600 requests a minute, and from v3 (15 a minute) for the few places v2 spells differently. About three minutes.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const API = 'https://api.myquran.com';
const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../src-tauri/src/domain/prayer/places.json',
);
const V2_PAUSE_MS = 250;
const V3_PAUSE_MS = 5000;

async function read(path) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await globalThis.fetch(`${API}${path}`, {
      headers: { 'user-agent': 'Pewit-list' },
    });
    if (response.ok) return (await response.json()).data;
    if (attempt === 4) throw new Error(`${path}: ${response.status}`);
    await sleep(1000 * Math.max(5, Number(response.headers.get('retry-after')) || 0));
  }
}

/** `KAB. PANGKAJENE DAN KEPULAUAN` → `Kab. Pangkajene dan Kepulauan`. */
function readable(name) {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s.\-/(])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
    .replace(/ Dan /g, ' dan ')
    .replace(/^Dki /, 'DKI ')
    .replace(/^(.+) Kab\. /, '$1, Kab. ');
}

const month = new Date().toISOString().slice(0, 7);
const places = await read('/v3/sholat/kabkota/semua');
// A name v2 has twice (Sofifi) says nothing, so it is read from v3 as well.
const numbered = Map.groupBy(await read('/v2/sholat/kota/semua'), (place) => place.lokasi);
const numbers = new Map(
  [...numbered].filter(([, same]) => same.length === 1).map(([name, [one]]) => [name, one.id]),
);

const provinces = {};
for (const { id, lokasi } of places) {
  const number = numbers.get(lokasi);
  const province = number
    ? (await read(`/v2/sholat/jadwal/${number}/${month.replace('-', '/')}`)).daerah
    : (await read(`/v3/sholat/jadwal/${id}/${month}`)).prov;
  (provinces[readable(province)] ??= []).push([id, readable(lokasi)]);
  await sleep(number ? V2_PAUSE_MS : V3_PAUSE_MS);
}

// One place per line, so a change of the list is easy to read in a diff.
const text = Object.keys(provinces)
  .sort()
  .map((province) => {
    const rows = provinces[province]
      .sort((a, b) => a[1].localeCompare(b[1], 'id'))
      .map((row) => `    [${row.map((text) => JSON.stringify(text)).join(', ')}]`);
    return `  ${JSON.stringify(province)}: [\n${rows.join(',\n')}\n  ]`;
  });
writeFileSync(OUT, `{\n${text.join(',\n')}\n}\n`);
console.log(`${places.length} places in ${text.length} provinces`);
