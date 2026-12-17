# Share service

Share a doc or note as a link (D-078, Phase 11). The server only ever holds ciphertext: Pewit encrypts, the key
travels in the link's `#fragment` (never sent to a server), and the viewer in the browser decrypts.

| Path                      | What                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `format.mjs`              | The wire format (version 1) on WebCrypto: `seal`, `open`, base64url. Used by the viewer and tests |
| `vectors/v1.json`         | A fixed key, nonce and plaintext and the blob made from them. Both sides must keep matching it    |
| `scripts/make-vector.mjs` | Writes the vector. Run only to create a new format version                                        |
| `test/`                   | `node --test` (no dependencies): `pnpm test:share`                                                |

The Rust side is `apps/desktop/src-tauri/src/domain/share_crypto.rs`; its tests read the same `vectors/v1.json`, so a
change to either side that breaks the other fails a test.

**Format (v1):** `blob = 0x01 || nonce (12 bytes) || AES-256-GCM(plaintext, key, AAD "pewit-share-v1")`, where the
last part is the ciphertext followed by the 16-byte tag. The key is 32 random bytes; a nonce is never reused with a
key. The plaintext is at most 1 MiB.

The Worker (`src/`) and the viewer come in Phase 11B.
