// End-to-end check of a deployed share service, the way Pewit will use it (D-078):
// create, read, open with the key, update, read again, a picture and an answer (D-157), delete, read again (gone), delete again (idempotent).
//
//   node scripts/smoke.mjs https://share-dev.pewit.my.id            # leaves nothing behind
//   node scripts/smoke.mjs https://share-dev.pewit.my.id --keep     # keeps one share and prints its link to open
//
//   node scripts/smoke.mjs http://localhost:8787                   # a local Worker (`wrangler dev`)
//
// It sends only a short test text and prints no token.
import { answerAad, fileAad, markToken, open, seal, toBase64Url, tokenHash } from '../format.mjs';

const base = process.argv[2]?.replace(/\/$/, '');
const keep = process.argv.includes('--keep');
if (!base || !/^(https:\/\/|http:\/\/localhost:\d+$)/.test(base)) {
  console.error('usage: node scripts/smoke.mjs https://<host> [--keep]');
  process.exit(2);
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
  if (!ok) failed += 1;
}

const octets = { 'content-type': 'application/octet-stream' };
const payload = (text) =>
  new TextEncoder().encode(
    JSON.stringify({
      v: 1,
      kind: 'note',
      title: 'Smoke test',
      markdown: text,
      sharedAt: Date.now(),
    }),
  );

// A deploy takes a while to reach every edge, so an answer right after it may still be from the old version, and two requests
// may meet two versions. A link nobody has answers `not_found` at the newest path and 404 or 405 elsewhere, so the checks
// start once that answer came several times in a row. Without it they run anyway and say what is wrong.
const NEWEST = `/api/v1/shares/${'A'.repeat(22)}/marks`;
const IN_A_ROW = 5;
for (let attempt = 0, seen = 0; attempt < 45 && seen < IN_A_ROW; attempt += 1) {
  const answer = await fetch(`${base}${NEWEST}`).catch(() => null);
  const body = answer?.status === 404 ? await answer.text() : '';
  seen = body.includes('not_found') ? seen + 1 : 0;
  await new Promise((done) => setTimeout(done, seen > 0 ? 1000 : 2000));
}
const health = await fetch(`${base}/healthz`);
check(
  'health check answers ok',
  health.status === 200 && (await health.text()) === '{"status":"ok"}',
  String(health.status),
);

const key = crypto.getRandomValues(new Uint8Array(32));
const first = await seal(key, payload('# First\n\nHello from the smoke test.'));

const created = await fetch(`${base}/api/v1/shares?expiresInDays=1`, {
  method: 'POST',
  headers: octets,
  body: first,
});
check('create returns 201', created.status === 201, String(created.status));
const { id, deleteToken, expiresAt } = await created.json();
check('expiry is about a day away', Math.abs(expiresAt - (Date.now() + 86_400_000)) < 120_000);

const read = await fetch(`${base}/api/v1/shares/${id}`);
check('read returns 200', read.status === 200);
check('read says when it ends', read.headers.get('x-pewit-expires-at') === String(expiresAt));
const bytes = new Uint8Array(await read.arrayBuffer());
const text = new TextDecoder().decode(await open(key, bytes));
check('the blob opens with the key', text.includes('Hello from the smoke test'));

const auth = { authorization: `Bearer ${deleteToken}` };
const second = await seal(key, payload('# Second\n\nUpdated.'));
const updated = await fetch(`${base}/api/v1/shares/${id}`, {
  method: 'PUT',
  headers: { ...octets, ...auth },
  body: second,
});
check('update returns 200', updated.status === 200, String(updated.status));
const reread = new Uint8Array(await (await fetch(`${base}/api/v1/shares/${id}`)).arrayBuffer());
check(
  'read shows the update',
  new TextDecoder().decode(await open(key, reread)).includes('Updated.'),
);

const refused = await fetch(`${base}/api/v1/shares/${id}`, { method: 'DELETE' });
check('delete without a token is refused', refused.status === 401, String(refused.status));

// A list of findings: a picture, and a developer's answer.
const at = `${base}/api/v1/shares/${id}`;
const file = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
const finding = 'a1b2c3d4e5f60718';
const token = await markToken(key);
const answer = async (state, say) =>
  seal(
    key,
    new TextEncoder().encode(
      JSON.stringify({ v: say ? 2 : 1, round: 1, state, by: 'Smoke', ...(say && { say }) }),
    ),
    undefined,
    answerAad(id, finding),
  );
const send = async (state, headers, say) =>
  fetch(`${at}/marks/${finding}`, {
    method: 'PUT',
    headers: { ...octets, authorization: `Bearer ${token}`, ...headers },
    body: await answer(state, say),
  });

const early = await send('fixed', { 'if-none-match': '*' });
check('a link without answers refuses one', early.status === 403, String(early.status));
const allowed = await fetch(at, {
  method: 'PUT',
  headers: { ...octets, ...auth, 'x-pewit-mark-hash': await tokenHash(token) },
  body: second,
});
check('answers can be turned on', allowed.status === 200, String(allowed.status));

const picture = crypto.getRandomValues(new Uint8Array(1000));
const uploaded = await fetch(`${at}/files/${file}`, {
  method: 'PUT',
  headers: { ...octets, ...auth },
  body: await seal(key, picture, undefined, fileAad(file)),
});
check('a picture is stored', uploaded.status === 204, String(uploaded.status));
const shown = new Uint8Array(await (await fetch(`${at}/files/${file}`)).arrayBuffer());
check(
  'the picture opens with the key and its own id',
  toBase64Url(await open(key, shown, fileAad(file))) === toBase64Url(picture),
);

const marked = await send('fixed', { 'if-none-match': '*' });
check('a first answer is stored', marked.status === 200, String(marked.status));
const { rev } = await marked.json();
// R2 takes one write a second to the same key.
await new Promise((done) => setTimeout(done, 1100));
const twice = await send('fixed', { 'if-none-match': '*' });
check('a second first answer is a conflict', twice.status === 409, String(twice.status));
await new Promise((done) => setTimeout(done, 1100));
const undone = await send('open', { 'if-match': `"${rev}"` });
check('the answer seen can be replaced', undone.status === 200, String(undone.status));

// The largest answer: a text of 400 characters and two names of 60, four bytes each (D-185).
const wide = (count) => '\u{1f6e0}'.repeat(count);
const say = { id: 'A'.repeat(22), kind: 'question', by: wide(60), text: wide(400) };
await new Promise((done) => setTimeout(done, 1100));
const asked = await send('open', { 'if-match': `"${(await undone.json()).rev}"` }, say);
check('an answer with the longest text is stored', asked.status === 200, String(asked.status));
const { rev: last } = await asked.json();
const flood = await send('open', { 'if-match': `"${last}"` }, { ...say, text: wide(700) });
check('a larger one is refused', flood.status === 413, String(flood.status));

const marks = await fetch(`${at}/marks`);
const [mark] = (await marks.json()).marks;
const said = await open(
  key,
  Uint8Array.from(Buffer.from(mark.answer, 'base64url')),
  answerAad(id, finding),
);
const kept = JSON.parse(new TextDecoder().decode(said));
check('the answers can be read', kept.state === 'open' && kept.say?.text === say.text);
const same = await fetch(`${at}/marks`, {
  headers: { 'if-none-match': marks.headers.get('etag') ?? '' },
});
check('asking again when nothing changed is 304', same.status === 304, String(same.status));

const page = await fetch(`${base}/d/${id}`);
check(
  'viewer page is served',
  page.status === 200 &&
    (page.headers.get('content-security-policy') ?? '').includes("default-src 'none'"),
);

if (keep) {
  console.log(
    `\nOpen this link (it ends in a day, and removes itself):\n${base}/d/${id}#${toBase64Url(key)}\n`,
  );
} else {
  const removed = await fetch(`${base}/api/v1/shares/${id}`, { method: 'DELETE', headers: auth });
  check('delete returns 204', removed.status === 204, String(removed.status));
  check('a removed share is gone', (await fetch(`${base}/api/v1/shares/${id}`)).status === 404);
  check('its picture is gone', (await fetch(`${at}/files/${file}`)).status === 404);
  check('its answers are gone', (await fetch(`${at}/marks`)).status === 404);
  const again = await fetch(`${base}/api/v1/shares/${id}`, { method: 'DELETE', headers: auth });
  check('deleting again is still a success', again.status === 204, String(again.status));
}

process.exit(failed === 0 ? 0 : 1);
