// End-to-end check of a deployed share service, the way Pewit will use it (D-078):
// create, read, open with the key, update, read again, delete, read again (gone), delete again (idempotent).
//
//   node scripts/smoke.mjs https://share-dev.pewit.my.id            # leaves nothing behind
//   node scripts/smoke.mjs https://share-dev.pewit.my.id --keep     # keeps one share and prints its link to open
//
// It sends only a short test text and prints no token.
import { open, seal, toBase64Url } from '../format.mjs';

const base = process.argv[2]?.replace(/\/$/, '');
const keep = process.argv.includes('--keep');
if (!base?.startsWith('https://')) {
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

// A deploy takes a few seconds to reach every edge, so the first answer after it may still be from the old version.
// The check is tried a few times before it counts as a failure.
let health;
for (let attempt = 0; attempt < 6; attempt += 1) {
  health = await fetch(`${base}/healthz`);
  if (health.status === 200) break;
  await new Promise((done) => setTimeout(done, 2000));
}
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
  const again = await fetch(`${base}/api/v1/shares/${id}`, { method: 'DELETE', headers: auth });
  check('deleting again is still a success', again.status === 204, String(again.status));
}

process.exit(failed === 0 ? 0 : 1);
