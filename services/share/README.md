# Share service

Share a doc, note or list of todos as a link (D-078, Phase 11). The server only ever holds ciphertext: Pewit encrypts, the key
travels in the link's `#fragment` (never sent to a server), and the viewer in the browser decrypts.

| Path                           | What                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`                         | The Cloudflare Worker (TypeScript): the API, the router, the daily clean-up                                                                                |
| `viewer/`                      | The page that decrypts and renders a link in the browser (built into `public/`, not checked in)                                                            |
| `format.mjs`                   | The wire format (version 1) on WebCrypto: `seal`, `open`, base64url. Used by the viewer and tests                                                          |
| `vectors/v1.json` to `v3.json` | A fixed key, nonce and plaintext and the blob made from them (v2: a doc and the docs it links to; v3: a list of todos). Both sides must keep matching them |
| `scripts/make-vector.mjs`      | Writes the vectors. Run only to create a new payload or format version                                                                                     |
| `scripts/smoke.mjs`            | Walks a deployed service through create, read, update and delete                                                                                           |
| `wrangler.toml`                | Config for tests, `dev` and `production`. No secrets: the Worker has none                                                                                  |
| `test/`                        | `format.test.mjs` (node), `worker/` (Miniflare), `viewer/` (jsdom)                                                                                         |

The Rust side is `apps/desktop/src-tauri/src/domain/share_crypto.rs`; its tests read the same `vectors/v1.json`, `v2.json` and `v3.json`, so a
change to either side that breaks the other fails a test.

**Format (v1):** `blob = 0x01 || nonce (12 bytes) || AES-256-GCM(plaintext, key, AAD "pewit-share-v1")`, where the
last part is the ciphertext followed by the 16-byte tag. The key is 32 random bytes; a nonce is never reused with a
key. The plaintext is at most 1 MiB. Inside, Pewit puts JSON: `{ "v": 1, "kind": "doc" | "note", "title", "markdown",
"sharedAt" }`.

**Payload version 2 (D-090):** the same wire format and the same limit for everything together, with one more field:
`"docs": [{ "id": "1", "title", "markdown" }, …]`, the docs that travel with the first one, numbered from 1 in order, at
most 19 (20 with the first). Links between them are written `?doc=<id>` (`?doc=0` is the first doc). A link with no
other docs is still written as version 1, byte for byte as before; the viewer reads both. The page opens a doc from
the query `?doc=<id>`, which holds no secret (the key stays in the `#fragment` of every address).

**Payload version 3 (D-091):** a list of todos, in the same wire format and limit:
`{ "v": 3, "kind": "todos", "title", "sharedAt", "items": [{ "key", "title", "due"?, "time"?, "done", "starred" }] }`.
`key` is 16 lowercase hex digits, different for each item (a reader's ticks are kept under it); `due` is `YYYY-MM-DD`
and `time` `HH:MM`, only with a due date. At least 1 item and at most 500. No notes, steps or ids are ever sent. The
page groups the items by due date in the reader's own calendar and builds them from text only (`viewer/list.ts`).

## API

JSON errors look like `{ "error": "<code>" }`. No CORS: only Pewit calls the API and the viewer is same-origin.

| Request                                           | Auth                   | Answer                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/shares?expiresInDays=1\|7\|30`      | none, 10 a minute / IP | `201 { id, deleteToken, expiresAt }`. Body: the blob, `content-type: application/octet-stream`, 29 B to 1 MiB+29                                                                                                                                                                                                    |
| `GET /api/v1/shares/:id`                          | none                   | `200` the blob, `x-pewit-expires-at` (ms); `404` when missing or expired                                                                                                                                                                                                                                            |
| `PUT /api/v1/shares/:id`                          | `Bearer <deleteToken>` | `200 { expiresAt }`: replaces the blob, keeps the expiry. `401` no token, `403` wrong token, `404`, `409` race                                                                                                                                                                                                      |
| `PUT /api/v1/shares/:id?expiresInDays=1\|7\|30`   | `Bearer <deleteToken>` | As `PUT` above, and the end also moves to now + the days, never earlier than it is. Any other value, or the parameter given twice, is `400`                                                                                                                                                                         |
| `PATCH /api/v1/shares/:id?expiresInDays=1\|7\|30` | `Bearer <deleteToken>` | `200 { expiresAt }`: keeps the link for longer and nothing else (the blob, the token and the updated time are untouched). The end is now + the days, never earlier than it is; asking for less than it has changes nothing. `400` no or a bad `expiresInDays`, `401`, `403`, `404` (also an ended link), `409` race |
| `DELETE /api/v1/shares/:id`                       | `Bearer <deleteToken>` | `204`, also when it is already gone                                                                                                                                                                                                                                                                                 |
| `GET /healthz`                                    | none                   | `200 {"status":"ok"}`, or `503 {"status":"unavailable"}` when storage does not answer. No data about links or readers; shares the read limit of 120 a minute per address (`429`)                                                                                                                                    |
| `GET /d/:id`                                      | none                   | The viewer page, under a strict CSP                                                                                                                                                                                                                                                                                 |

Other codes: `400` bad expiry, size or version byte; `405` wrong method (with `Allow`); `413` too large; `415` wrong
content type; `429` rate limited (`Retry-After: 60`). Reads, updates and deletes are limited to 120 a minute per IP.

The server keeps, per share: the blob, the SHA-256 of the delete token (compared in constant time), the expiry and
two timestamps. It never sees the key, the title or the text, and logs nothing about a request.

## Health and uptime

`GET /healthz` is for an uptime check (an APX Uptime monitor on `https://share.pewit.my.id/healthz`, expecting `200`
and the text `ok`). It asks storage one question that has no answer to leak and says only `ok` or `unavailable`. It
counts against the same per-address limit as other reads, so a check every minute is far below it. Cloudflare's own
dashboard (Workers, Metrics) holds the aggregate numbers for errors and rate-limit hits; they carry no link and no
reader.

## Work on it

```
pnpm --filter share test        # builds the viewer, then Worker and viewer tests
pnpm --filter share typecheck
pnpm --filter share dev         # local Worker with a local R2 (nothing leaves your Mac)
pnpm --filter share deploy:dev  # needs `wrangler login` (OAuth) or CLOUDFLARE_API_TOKEN
node services/share/scripts/smoke.mjs https://share-dev.pewit.my.id [--keep]
```

A deploy is always `--env dev` or `--env production`. `.github/workflows/share-deploy.yml` deploys dev on a push to
`main` and production only by hand; it stops with a notice when `CLOUDFLARE_API_TOKEN` is not set.
