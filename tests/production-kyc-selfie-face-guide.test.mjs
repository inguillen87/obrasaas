import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {inflateSync} from 'node:zlib';
import {legacyBoundaryKind} from '../src/lib/legacy-access-boundary.js';

const asset = name => readFileSync(new URL('../public/kyc/face-guide/' + name, import.meta.url));
// Public-domain NASA astronaut, distributed with scikit-image v0.22.0.
// https://scikit-image.org/docs/0.22.x/api/skimage.data.html#skimage.data.astronaut
// Crop (120,0)-(328,208), 128x128 luminance samples, DEFLATE compressed.
const portrait = inflateSync(readFileSync(new URL('./fixtures/face-guide-nasa-128.gray.zlib', import.meta.url)));
function frame(width, height, crops) {
  const data = new Uint8ClampedArray(width * height * 4).fill(160);
  for (const [left, top] of crops) {
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const at = ((top + y) * width + left + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = portrait[y * 128 + x];
      data[at + 3] = 255;
    }
  }
  return {width, height, data};
}

test('production serves only the named detection assets for reading, with pinned runtime, model and license', () => {
  for (const [name, hash] of [
    ['facefinder.bin','d8014993e7298c7b1865d1f8b855d6dbf4ec5c808bf879e2091ab6837abf90cd'],
    ['pico.js','785b981cc79e5fa3f7557dc3fa7773629d7529994d7627de41b77d8687649309'],
    ['pico-LICENSE.txt','3769f26981094bcd4e45134dc3101f9e2fbde28c2bfe15534557b4c089f2f521'],
  ]) assert.equal(createHash('sha256').update(asset(name)).digest('hex'), hash);
  for (const name of ['worker.js','pico.js','facefinder.bin','pico-LICENSE.txt']) {
    const url = '/kyc/face-guide/' + name;
    assert.equal(legacyBoundaryKind(url, 'GET'), 'public');
    assert.equal(legacyBoundaryKind(url, 'POST'), 'private-api');
  }
  assert.equal(legacyBoundaryKind('/kyc/face-guide/private.jpg'), 'private-page');
});

test('real worker and weights distinguish zero, one centred, off-centre and multiple faces with a single asset request', async t => {
  const outbound = [], results = [];
  let modelReady;
  const ready = new Promise(resolve => { modelReady = resolve; });
  const context = vm.createContext({
    Uint8ClampedArray,
    importScripts(path) {
      assert.equal(path, './pico.js');
      vm.runInContext(asset('pico.js').toString(), context);
    },
    async fetch(path, options) {
      outbound.push({path, method: options.method || 'GET', body: options.body});
      assert.equal(options.credentials, 'omit');
      assert.equal(options.integrity, 'sha256-' + createHash('sha256').update(asset('facefinder.bin')).digest('base64'));
      return new Response(asset('facefinder.bin'));
    },
    postMessage(message) {
      if (message === 'MODEL_READY' || message === 'FACE_UNAVAILABLE') modelReady(message);
      results.push(message);
    },
  });
  context.self = context;
  vm.runInContext(asset('worker.js').toString(), context);
  assert.equal(await ready, 'MODEL_READY');
  const start = performance.now();
  for (const [input, expected] of [
    [frame(128,128,[]), 'FACE_MISSING'],
    [frame(128,128,[[0,0]]), 'FACE_READY'],
    [frame(320,180,[[0,20]]), 'FACE_CENTER'],
    [frame(320,180,[[0,24],[192,24]]), 'FACE_MULTIPLE'],
  ]) {
    context.onmessage({data:input});
    assert.equal(results.at(-1), expected);
  }
  t.diagnostic('Four lab frames in ' + Math.round(performance.now() - start) + ' ms on this host.');
  assert.deepEqual(outbound, [{path:'./facefinder.bin', method:'GET', body:undefined}]);
});
