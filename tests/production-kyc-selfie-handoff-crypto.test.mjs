import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {
  createHandoffKey, decryptHandoffSelfie, encryptHandoffSelfie, makeHandoffFragment, parseHandoffFragment,
} from '../src/app/(identity)/cuenta/kyc-selfie-handoff-crypto.mjs';

// A generated 3-by-3 solid-color JPEG contains no personal image or metadata.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJQBY1//2Q==', 'base64');
const file = () => new File([jpeg], 'device-camera.jpg', {type: 'image/jpeg'});
async function pairing() {
  return {id: randomUUID(), key: await createHandoffKey(), token: await createHandoffKey()};
}

test('the local QR round-trips in a fragment; a normal browser request contains no key or mobile token', async () => {
  const pair = await pairing();
  assert.notEqual(pair.key, pair.token);
  assert.equal(Buffer.from(pair.key, 'base64url').length, 32);
  const hash = makeHandoffFragment(pair);
  assert.deepEqual(parseHandoffFragment(hash), pair);
  const url = new URL(hash, 'https://example.test/cuenta');
  assert.equal(url.search, '');
  url.hash = '';
  assert.equal(url.href, 'https://example.test/cuenta');
  for (const invalid of [null, hash.slice(1), hash + '=', hash + '\n', hash + '.extra',
    hash.replace('#kyc-selfie=1.', '#kyc-selfie=2.'), hash.replace(pair.token, 'bad.token'), '?q=' + hash]) {
    assert.equal(parseHandoffFragment(invalid), null);
  }
  for (const key of ['x', pair.key + '=', 'A'.repeat(42) + 'B']) {
    assert.throws(() => makeHandoffFragment({...pair, key}));
  }
});

test('AES-GCM uses fresh 96-bit IVs, discloses only the envelope and recovers the same JPEG bytes', async () => {
  const pair = await pairing();
  const [a,b] = await Promise.all([1,2].map(() => encryptHandoffSelfie({...pair, file: file()})));
  assert.notEqual(a.iv, b.iv);
  assert.equal(Buffer.from(a.iv, 'base64url').length, 12);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.deepEqual(Object.keys(a).sort(), ['ciphertext','iv','v']);
  assert.equal(Buffer.from(a.ciphertext, 'base64url').length, jpeg.length + 16);
  const recovered = await decryptHandoffSelfie({...pair, envelope: a});
  assert.equal(recovered.type, 'image/jpeg');
  assert.equal(recovered.name, 'selfie.jpg');
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()), jpeg);
});

test('another handoff ID or key, modified IV, modified ciphertext and unknown version cannot return a photo', async () => {
  const pair = await pairing();
  const sealed = await encryptHandoffSelfie({...pair, file: file()});
  const change = str => (str[0] === 'A' ? 'B' : 'A') + str.slice(1);
  const decrypt = (envelope, extra={}) => decryptHandoffSelfie({...pair, ...extra, envelope});
  await assert.rejects(decrypt(sealed, {id: randomUUID()}));
  await assert.rejects(decrypt(sealed, {key: await createHandoffKey()}));
  for (const envelope of [{...sealed, iv: change(sealed.iv)}, {...sealed, ciphertext: change(sealed.ciphertext)},
    {...sealed,v:2}, {...sealed, extra:'unexpected'}, {...sealed,ciphertext:sealed.ciphertext+'='},
    {...sealed,iv:'x'.repeat(17)}, {...sealed,ciphertext:'x'.repeat(1_398_124)}]) {
    await assert.rejects(decrypt(envelope));
  }
});

test('JPEG MIME, bytes and size are checked before sealing and verified again after authenticated decryption', async () => {
  const pair = await pairing();
  for (const invalid of [new Blob([jpeg], {type:'image/png'}), new Blob(['text'], {type:'image/jpeg'}),
    new Blob([new Uint8Array(1024*1024+1)], {type:'image/jpeg'}), new Blob([jpeg.subarray(0,-2)], {type:'image/jpeg'})]) {
    await assert.rejects(encryptHandoffSelfie({...pair,file:invalid}));
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', Buffer.from(pair.key,'base64url'), 'AES-GCM', false, ['encrypt']);
  const additionalData = new TextEncoder().encode('ObraSaaS/selfie-handoff/v1/image/jpeg/' + pair.id);
  const bytes = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,new Uint8Array([255,216,0,0,255,217]));
  const envelope = {v:1,iv:Buffer.from(iv).toString('base64url'),ciphertext:Buffer.from(bytes).toString('base64url')};
  await assert.rejects(decryptHandoffSelfie({...pair,envelope}), /No pudimos abrir/);
});
