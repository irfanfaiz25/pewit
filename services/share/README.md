# Share service

Share a doc, note, list of todos or list of findings as a link (D-078, Phase 11). The server only ever holds ciphertext: Pewit encrypts, the key
travels in the link's `#fragment` (never sent to a server), and the viewer in the browser decrypts.

| Path                           | What                                                                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`                         | The Cloudflare Worker (TypeScript): the API, the router, the daily clean-up                                                                                    |
| `viewer/`                      | The page that decrypts and renders a link in the browser (built into `public/`, not checked in)                                                                |
| `format.mjs`                   | The wire format (version 1) on WebCrypto: `seal`, `open`, base64url. Used by the viewer and tests                                                              |
| `vectors/v1.json` to `v4.json` | A fixed key, nonce and plaintext and the blob made from them (v2: a doc and the docs it links to; v3: todos; v4: findings). Both sides must keep matching them |
| `vectors/v4-more.json`         | A list with everything that came after 1.0.0-beta.20. `v4.json` stays as beta.20 makes it, which shows that nothing else changed                               |
| `vectors/v4-video.json`        | A list with recordings (22J): of a first picture, of a later one, and a finding without                                                                        |
| `vectors/parts.json`           | The same for a picture, an answer, an answer with a text and the mark token of a list of findings                                                              |
| `vectors/answers.json`         | Answers, right and wrong, and what the page and Pewit both have to read in them                                                                                |
| `scripts/make-vector.mjs`      | Writes the vectors. Run only to create a new payload or format version                                                                                         |
| `scripts/smoke.mjs`            | Walks a deployed service through create, read, update and delete                                                                                               |
| `scripts/two-developers.mjs`   | Two browsers as two developers, for the app's ignored test `dev_service_talks_with_two_developers`                                                             |
| `wrangler.toml`                | Config for tests, `dev` and `production`. No secrets: the Worker has none                                                                                      |
| `test/`                        | `format.test.mjs` (node), `worker/` (Miniflare), `viewer/` (jsdom)                                                                                             |

The Rust side is `apps/desktop/src-tauri/src/domain/share_crypto.rs`; its tests and those of `share_bundle.rs`, `share_list.rs` and `share_findings.rs` read the same vectors, so a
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

**Payload version 4 (D-157):** a list of findings, in the same wire format and limit:
`{ "v": 4, "kind": "findings", "title", "sharedAt", "answers", "replies"?, "preparing"?, "items": [{ "key", "kind": "issue" | "idea" | "question",
"title", "expected"?, "note"?, "project"?, "app"?, "address"?, "page"?, "system"?, "foundAt", "state": "open" | "fixed" | "done", "round",
"by"?, "picture"?: { "file", "width", "height" }, "seen"?, "more"?, "urgent"?, "talk"? }] }`. `key` is 16 lowercase hex digits; at most 500 items and 200 pictures. `answers` says whether
the page offers "Mark as fixed". `seen` is the `rev` of the answer Pewit has taken over for that finding (D-164): the page ignores that answer, because `state` has it already. With `preparing` the list is empty and its pictures are still being sent. A version the page does not know says that the page is
out of date.
`urgent` is `true` or absent. Pewit sends the items in the order to show them: urgent and not done first (D-186).

What came after beta.20 is only added, and left out when there is nothing to say, so older pages and apps read the same list (D-174, D-185):

| Field     | What                                                                                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replies` | `true` when this Pewit reads answer version 2. The page offers to write only then. Sent from 1.0.0-beta.21 on, while writing is on for the link                                                                                                                                                      |
| `more`    | Up to 5 pictures after `picture`, in the same form. They count for the 200 of a link. Sent from 1.0.0-beta.21 on                                                                                                                                                                                     |
| `urgent`  | `true`                                                                                                                                                                                                                                                                                               |
| `talk`    | The last 6 messages, the oldest first: `{ "id"?, "from": "developer" \| "tester", "kind": "question" \| "intended" \| "reply", "by"?, "text", "at" }`. `id` is the one of a developer's text, so the page shows it once when it is still in an answer too. The page skips a message it does not know |

**A recording (22J):** a picture, the first or one of `more`, can have `"video": { "parts", "bytes", "ms" }` after its `height`. The picture is
the first frame of it. `parts` are the ids of 1 to 10 files in their order, all different. Each is stored, encrypted and fetched like a picture, holds
at most 900 KiB, and counts for the 200 files of a link. Joined they are an MP4 (H.264, no sound) of `bytes` bytes (at most 8 MiB) and `ms`
milliseconds (at most 31,000). Only the first recording of a finding counts. The page leaves out a `video` that is not like this and still shows the
picture; an older page or app does not know it and shows the picture too. The page fetches the parts only when somebody presses play, three at a
time, each at most three times, and "Try again" goes on with the ones that are missing. The policy of the page has `media-src blob:` for it.

Over 1 MiB, Pewit leaves out the oldest messages of all findings first. Only when that is not enough the list cannot be sent.

The page shows version 4 with a script of its own (`viewer/findings-page.ts`, built like the highlighter and loaded only for it, at most 19 KB gzip; D-163):
`board.ts` runs the list, `findings.ts` draws a card and `shots.ts` its pictures (also in the app's preview), `dom.ts` makes elements, `link.ts` makes the requests, `answers.ts` has the rules for answers and names,
`compose.ts` is the field for a text, `drafts.ts` keeps what was typed in this browser until it is sent, `pictures.ts` loads pictures, `recordings.ts` loads recordings and `player.ts` plays them on the card, and `findings-text.ts` writes Markdown and the text for an AI agent.

Its other parts are blobs under the same key, each with an AAD of its own, so two that were swapped do not open:

| Part                  | AAD                                         | Plaintext                                                                                              |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A picture             | `pewit-share-file-v1:<file>`                | PNG or JPEG, at most 1 MiB                                                                             |
| A part of a recording | `pewit-share-file-v1:<file>`                | A piece of an MP4, at most 900 KiB                                                                     |
| An answer             | `pewit-share-answer-v1:<link id>:<finding>` | `{ "v": 1, "round", "state": "fixed" \| "open", "by" }`, or version 2 below; at most 2.5 KiB as a blob |

**Answer version 2** is written only with a text: `{ "v": 2, "round", "state", "by", "say": { "id", "kind": "question" | "intended", "by"?, "text" } }`. `id` is
16 random bytes in base64url. `text` has at most 400 characters and keeps its line breaks. `say.by` is there only when the text is somebody else's: a finding has
one answer, so while Pewit has not read the last text (`rev` is not `seen`), the page sends it along with the answer that takes its place, and Pewit takes each `id` once.
An answer whose `say` cannot be read is skipped whole. A Pewit up to beta.20 skips version 2.

The **mark token** is `base64url(SHA-256("pewit-share-mark-v1:" || key))`. Whoever has the full link can make it; the service gets only its SHA-256.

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
| `POST` or `PUT` above with `X-Pewit-Mark-Hash`    | as above               | Readers may answer: base64url of the SHA-256 of the mark token. `none` turns it off; without the header a `PUT` leaves it as it is. Anything else is `400`                                                                                                                                                          |
| `GET /api/v1/shares/:id/files/:file`              | none                   | `200` the encrypted picture; `404`                                                                                                                                                                                                                                                                                  |
| `PUT /api/v1/shares/:id/files/:file`              | `Bearer <deleteToken>` | `204`. `:file` is 16 random bytes, base64url, chosen by Pewit; the same id again replaces it. Body as for a link. `400`, `401`, `403`, `404`, `413 too_large`, `413 too_many` over 200                                                                                                                              |
| `DELETE /api/v1/shares/:id/files/:file`           | `Bearer <deleteToken>` | `204`, also when it is already gone                                                                                                                                                                                                                                                                                 |
| `GET /api/v1/shares/:id/marks`                    | none                   | `200 { marks: [{ key, answer, at, rev }] }` with an `ETag`; `304` for the same tag in `If-None-Match`. `answer` is the blob in base64url, `at` the service's time (ms)                                                                                                                                              |
| `PUT /api/v1/shares/:id/marks/:key`               | `Bearer <markToken>`   | `200 { at, rev }`. Body: the blob, 29 B to 2.5 KiB (2,560 bytes). Needs `If-None-Match: *` for a first answer or `If-Match: "<rev>"` to replace the one seen; otherwise `400`. `409` another answer came first, `403` wrong token or answers are off, `413 too_many` over 500                                       |
| `DELETE /api/v1/shares/:id/marks/:key`            | `Bearer <deleteToken>` | `204`, also when it is already gone                                                                                                                                                                                                                                                                                 |
| `GET /healthz`                                    | none                   | `200 {"status":"ok"}`, or `503 {"status":"unavailable"}` when storage does not answer. No data about links or readers; shares the read limit of 120 a minute per address (`429`)                                                                                                                                    |
| `GET /d/:id`                                      | none                   | The viewer page, under a strict CSP                                                                                                                                                                                                                                                                                 |

Other codes: `400` bad expiry, size or version byte; `405` wrong method (with `Allow`); `413` too large; `415` wrong
content type; `429` rate limited (`Retry-After: 60`). Reads, updates and deletes are limited to 120 a minute per IP, and
pictures to 1,200 of their own.

The server keeps, per share: the blob, the SHA-256 of the delete token (compared in constant time), the expiry and
two timestamps, and for a list of findings the hash of the mark token, the encrypted pictures and the encrypted answers with
their times. Pictures (`f/<id>/`) and answers (`m/<id>/`) count only while their link does. Removing a link removes them too, and the daily clean-up takes
what is left of a link that is gone. The service never sees the key, the title or the text, and logs nothing about a request.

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
node services/share/scripts/smoke.mjs http://localhost:8787  # against `wrangler dev`
node services/share/scripts/smoke.mjs https://share-dev.pewit.my.id [--keep]
```

A deploy is always `--env dev` or `--env production`. `.github/workflows/share-deploy.yml` deploys dev on a push to
`main` and production only by hand; it stops with a notice when `CLOUDFLARE_API_TOKEN` is not set.

Order of a release: dev, then production, then the app. Released versions of Pewit stay in use, so the API only grows.

**Never roll the Worker back past the first one with `/files` and `/marks` (Phase 19).** An older one does not know pictures and answers, and drops the hash of the mark
token when a list is updated, so developers can no longer answer. Fix forward (D-165).
