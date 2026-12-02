import assert from 'node:assert/strict';

const selector = 'fieldset[aria-label="Fotografía del rostro"]';
const captures = new WeakMap();

export async function takeSyntheticSelfie(page, click) {
 assert.equal(new URL(page.url()).hostname, '127.0.0.1');
 assert.equal(await page.$(selector + ' input[type=file]'), null, 'Selfie has no file chooser');
 await page.evaluate(() => {
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {configurable:true, value:async constraints => {
   if (constraints.audio !== false || constraints.video?.facingMode?.ideal !== 'user') throw Error('Unexpected camera settings');
   const canvas = document.createElement('canvas');
   canvas.width = 640;
   canvas.height = 480;
   const context = canvas.getContext('2d');
   const draw = () => {
    context.fillStyle = '#dae8ee';
    context.fillRect(0,0,640,480);
    context.fillStyle = '#243e50';
    context.font = '24px sans-serif';
    context.fillText('CÁMARA SINTÉTICA · PRUEBA LOCAL',35,240);
   };
   draw();
   const stream = canvas.captureStream(5);
   const timer = setInterval(draw,100);
   const track = stream.getVideoTracks()[0], stop = track.stop.bind(track);
   track.stop = () => { clearInterval(timer); stop(); };
   return stream;
  }});
 });
 await click(page, 'Usar cámara');
 await page.waitForFunction(selector => {
  const video = document.querySelector(selector + ' video');
  return video?.readyState >= 2 && video.videoWidth > 0 && video.srcObject?.active;
 }, {}, selector);
 await click(page, 'Tomar fotografía');
 await page.waitForSelector(selector + ' img');
 const bytes = await page.$eval(selector + ' img', async image => {
  const blob = await (await fetch(image.src)).blob();
  return { type: blob.type, data: Array.from(new Uint8Array(await blob.arrayBuffer())) };
 });
 assert.equal(bytes.type, 'image/jpeg');
 captures.set(page, Buffer.from(bytes.data));
}

export function assertCapturedSelfie(page, dataUrl) {
 assert.match(dataUrl, /^data:image\/jpeg;base64,/);
 assert.deepEqual(Buffer.from(dataUrl.split(',')[1], 'base64'), captures.get(page),
  'The submission contains the exact camera image reviewed in this page');
}
