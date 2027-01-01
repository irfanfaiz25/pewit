import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AAD,
  MAX_PLAINTEXT,
  answerAad,
  fileAad,
  fromBase64Url,
  markToken,
  open,
  seal,
  toBase64Url,
  tokenHash,
} from '../format.mjs';

const vector = JSON.parse(
  readFileSync(fileURLToPath(new URL('../vectors/v1.json', import.meta.url)), 'utf8'),
);
const key = fromBase64Url(vector.key);
const nonce = fromBase64Url(vector.nonce);
const blob = fromBase64Url(vector.blob);
const plaintext = new TextEncoder().encode(vector.plaintext);

test('the vector opens to its plaintext', async () => {
  assert.equal(new TextDecoder().decode(await open(key, blob)), vector.plaintext);
});

test('sealing with the vector key and nonce gives the vector blob', async () => {
  assert.deepEqual(await seal(key, plaintext, nonce), blob);
});

test('a fresh seal differs each time and opens again', async () => {
  const a = await seal(key, plaintext);
  const b = await seal(key, plaintext);
  assert.notDeepEqual(a, b);
  assert.deepEqual(await open(key, a), plaintext);
});

test('a changed byte anywhere is refused', async () => {
  for (const at of [1, 12, 13, blob.length - 1]) {
    const bad = Uint8Array.from(blob);
    bad[at] ^= 1;
    await assert.rejects(open(key, bad), `byte ${at}`);
  }
});

test('a wrong key, a wrong version and a short blob are refused', async () => {
  const other = Uint8Array.from(key);
  other[0] ^= 1;
  await assert.rejects(open(other, blob));
  const v2 = Uint8Array.from(blob);
  v2[0] = 2;
  await assert.rejects(open(key, v2), /version/);
  await assert.rejects(open(key, blob.subarray(0, 20)), /short/);
  await assert.rejects(open(key.subarray(0, 16), blob), /key length/);
});

test('the format is bound to its AAD', async () => {
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  await assert.rejects(
    crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: blob.subarray(1, 13),
        additionalData: new TextEncoder().encode('x'),
        tagLength: 128,
      },
      k,
      blob.subarray(13),
    ),
  );
  assert.equal(new TextDecoder().decode(AAD), 'pewit-share-v1');
});

test('more than 1 MiB is not sealed', async () => {
  await assert.rejects(seal(key, new Uint8Array(MAX_PLAINTEXT + 1)), /large/);
  assert.equal(
    (await seal(key, new Uint8Array(MAX_PLAINTEXT))).length,
    1 + 12 + MAX_PLAINTEXT + 16,
  );
});

test('base64url is strict and canonical (RFC 4648 vectors)', () => {
  const enc = new TextEncoder();
  for (const [text, expected] of [
    ['', ''],
    ['f', 'Zg'],
    ['fo', 'Zm8'],
    ['foo', 'Zm9v'],
    ['foob', 'Zm9vYg'],
    ['fooba', 'Zm9vYmE'],
    ['foobar', 'Zm9vYmFy'],
  ]) {
    assert.equal(toBase64Url(enc.encode(text)), expected);
    assert.equal(new TextDecoder().decode(fromBase64Url(expected)), text);
  }
  assert.deepEqual(toBase64Url(Uint8Array.of(0xfb, 0xff)), '-_8');
  for (const bad of ['Zg==', 'Zm9v+', 'Zm 9v', 'Z', 'Zh', 'Zm9=', '']) {
    if (bad === '') continue;
    assert.throws(() => fromBase64Url(bad), undefined, bad);
  }
});

test('the bundle vector (v2) opens to its plaintext and seals back to its blob', async () => {
  const bundle = JSON.parse(
    readFileSync(fileURLToPath(new URL('../vectors/v2.json', import.meta.url)), 'utf8'),
  );
  const bundleBlob = fromBase64Url(bundle.blob);
  assert.equal(new TextDecoder().decode(await open(key, bundleBlob)), bundle.plaintext);
  assert.deepEqual(
    await seal(key, new TextEncoder().encode(bundle.plaintext), fromBase64Url(bundle.nonce)),
    bundleBlob,
  );
  // The format itself is unchanged: the same version byte as before.
  assert.equal(bundleBlob[0], blob[0]);
});

const read = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../vectors/${name}`, import.meta.url)), 'utf8'));
const bytes = (text) => new TextEncoder().encode(text);

test('the vectors of a list of findings (v4) are in the same wire format', async () => {
  for (const name of ['v4.json', 'v4-more.json', 'v4-video.json']) {
    const { blob: sealed, plaintext: text } = read(name);
    assert.equal(new TextDecoder().decode(await open(key, fromBase64Url(sealed))), text);
    assert.deepEqual(await seal(key, bytes(text), nonce), fromBase64Url(sealed));
  }
});

test('a picture and an answer open only as what they are (parts.json)', async () => {
  const { file, answer, said } = read('parts.json');
  const own = [
    [file, fileAad(file.id)],
    [answer, answerAad(answer.share, answer.finding)],
    [said, answerAad(said.share, said.finding)],
  ];
  for (const [part, aad] of own) {
    const sealed = fromBase64Url(part.blob);
    assert.deepEqual(await seal(key, bytes(part.plaintext), nonce, aad), sealed);
    assert.deepEqual(await open(key, sealed, aad), bytes(part.plaintext));
  }
  // Swapped by a server: another picture, another finding, another link, or the list itself.
  await assert.rejects(open(key, fromBase64Url(file.blob), fileAad(answer.share)));
  for (const aad of [
    answerAad(answer.share, '0f1e2d3c4b5a6978'),
    answerAad(file.id, answer.finding),
    fileAad(file.id),
    AAD,
  ]) {
    await assert.rejects(open(key, fromBase64Url(answer.blob), aad));
  }
});

test('the mark token comes from the key alone, and is not the key', async () => {
  const { mark } = read('parts.json');
  assert.equal(await markToken(key), mark.token);
  assert.equal(await tokenHash(mark.token), mark.hash);
  assert.notEqual(mark.token, toBase64Url(key));
  const other = Uint8Array.from(key);
  other[31] ^= 1;
  assert.notEqual(await markToken(other), mark.token);
  await assert.rejects(markToken(key.subarray(0, 16)), /key length/);
});
