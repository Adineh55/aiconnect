import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPageKeys, deriveFrameKey, fromBase64url, importPrivateKey, openFrame, publicPointOf, sealFrame, toBase64url,
} from './frameCipher.ts';

// Vectors computed apart from the SDK with node:crypto (createECDH, hkdfSync, createCipheriv): the page's and
// the app's private keys are SHA-256 of a label, the session id the first 16 bytes of another, the IV 0 to 11.
const PAGE_JWK: JsonWebKey = {
  kty: 'EC', crv: 'P-256',
  d: 'KXfJRAPvARk0xo91EzUE9IVi_MD4ejin9k7zVLXBsmQ',
  x: 'sHThHZxeYpRMZxHEOfHDn6L5SdbxQTstnOHT2x9RYT8',
  y: 'JTs_UOm3TcPWTFhmfT2BIassTwEaw1BIvnNvP3rs850',
};
const APP_JWK: JsonWebKey = {
  kty: 'EC', crv: 'P-256',
  d: 'm4ObAlVRcItf2wY6i_w5dML3kLpv5pVHVDTYxgnqIhY',
  x: '2rwocUdOcMXRnuWk7ODHnqP6XwBAcVjzWtHstfqVteY',
  y: 'EpDnRG8znYUtDCkxH9Ac7FEH3qv35ySSWWcjHZ3VTSE',
};
const PAGE_POINT = 'BLB04R2cXmKUTGcRxDnxw5-i-UnW8UE7LZzh09sfUWE_'
  + 'JTs_UOm3TcPWTFhmfT2BIassTwEaw1BIvnNvP3rs850';
const APP_POINT = 'BNq8KHFHTnDF0Z7lpOzgx56j-l8AQHFY81rR7LX6lbXm'
  + 'EpDnRG8znYUtDCkxH9Ac7FEH3qv35ySSWWcjHZ3VTSE';
const SESSION = 'VNhhrDurK0Ze3cG8M045RQ';
const IV = Uint8Array.from({ length: 12 }, (_, index) => index);
const STATUS = { request: { id: 'r1', method: 'status' } };
const FRAME_1 = 'AAECAwQFBgcICQoLFQBjZ-5416XiJKOJ1OXn8X6da05cKrA1-ojiVbyeydQQjrFraL3SES0ybszz69mkVNpOskVf3j'
  + 'Glt1orVKEJdF6a_hywpOcH9jLBwOE';
const FRAME_2 = 'AAECAwQFBgcICQoLFQBjZ-5416biJKOJ1OXn8X6da05cPaMh4ZmzG-WG25Jb0LEje-3PEWp5bc2luZSyE5MZrUUchmak8'
  + 'FQjRUYkOOXGn0oT-GJqAjIM4m2BU2srGvErMcajsHI3qI4DcRCsyVMAscYm';

const pageKey = async () => deriveFrameKey(
  await importPrivateKey(PAGE_JWK), fromBase64url(APP_POINT), fromBase64url(SESSION),
);
const appKey = async () => deriveFrameKey(
  await importPrivateKey(APP_JWK), fromBase64url(PAGE_POINT), fromBase64url(SESSION),
);

test('the page derives the vectors\' key and seals the vectors\' frames byte for byte', async () => {
  const key = await pageKey();
  assert.equal(await sealFrame(key, { seq: 1, message: STATUS }, IV), FRAME_1);
  const result = { event: { id: 'r1', kind: 'result', result: { connected: false } } };
  assert.equal(await sealFrame(key, { seq: 2, message: result }, IV), FRAME_2);
});

test('the app\'s side derives the same key from its own private key and the page\'s point', async () => {
  assert.deepEqual(await openFrame(await appKey(), FRAME_1), { seq: 1, message: STATUS });
});

test('a tampered frame, a frame under another key or a cut frame does not open', async () => {
  const key = await pageKey();
  const bytes = fromBase64url(FRAME_1);
  bytes[20] ^= 0x01;
  await assert.rejects(openFrame(key, toBase64url(bytes)));
  const otherSession = await deriveFrameKey(
    await importPrivateKey(PAGE_JWK), fromBase64url(APP_POINT), fromBase64url('AAAAAAAAAAAAAAAAAAAAAA'),
  );
  await assert.rejects(openFrame(otherSession, FRAME_1));
  await assert.rejects(openFrame(key, FRAME_1.slice(0, 30)));
  await assert.rejects(openFrame(key, `${FRAME_1}!`));
});

test('a frame without a numbered message does not open', async () => {
  const key = await pageKey();
  const unnumbered = await sealFrame(key, { seq: 'one' as unknown as number, message: STATUS });
  await assert.rejects(openFrame(key, unnumbered));
});

test('a new key pair gives a raw uncompressed point and a private key the page cannot read back', async () => {
  const { keys, privateJwk } = await createPageKeys();
  assert.equal(keys.publicKey.length, 65);
  assert.equal(keys.publicKey[0], 0x04);
  assert.equal(keys.privateKey.extractable, false);
  assert.equal(privateJwk.kty, 'EC');
  assert.ok(publicPointOf(toBase64url(keys.publicKey)));
  assert.equal(publicPointOf(SESSION), null);
  assert.equal(publicPointOf(42), null);
  assert.equal(fromBase64url(`${SESSION}==`).length, 16);
});
