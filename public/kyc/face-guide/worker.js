// Runs only inside the camera preview's dedicated worker. Only framing hints
// leave this worker. Frame buffers, face boxes and classifier scores are ephemeral.
// pico.js: https://github.com/nenadmarkus/picojs/tree/afffa50ec4134a47005f2cbf8112eaa69f65f37e
// Facefinder: https://github.com/nenadmarkus/pico/tree/7d550c78b2c31a4e1dfc5bcdfe9da013297b5cc8
// Both MIT licensed. See pico-LICENSE.txt.
let classify;
async function loadGuide() {
  const response = await fetch('./facefinder.bin', {
    credentials: 'omit',
    mode: 'same-origin',
    redirect: 'error',
    integrity: 'sha256-2AFJk+cpjHsYZdH4uFXW2/TsXICL+HniCRq2g3q/kM0=',
  });
  if (!response.ok) throw new Error('Model unavailable');
  // Yield before the classic import so Chromium can finish attaching a debugger.
  importScripts('./pico.js');
  classify = self.pico.unpack_cascade(new Int8Array(await response.arrayBuffer()));
  self.postMessage('MODEL_READY');
}

function framingHint(frame) {
  const {width, height, data} = frame;
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 3 || height < 3 || width > 640 || height > 640 ||
      !(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) return 'FACE_UNAVAILABLE';
  const stride = Math.ceil(Math.max(width, height) / 320);
  const columns = Math.floor(width / stride), rows = Math.floor(height / stride);
  const pixels = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const pos = 4 * (row * stride * width + column * stride);
      pixels[row * columns + column] = (2 * data[pos] + 7 * data[pos + 1] + data[pos + 2]) / 10;
    }
  }
  const shortSide = Math.min(rows, columns);
  const detections = self.pico.run_cascade({pixels, nrows: rows, ncols: columns, ldim: columns}, classify, {
    shiftfactor: 0.08, minsize: Math.max(24, shortSide * 0.13), maxsize: shortSide, scalefactor: 1.12,
  });
  const faces = self.pico.cluster_detections(detections, 0.2).filter(([, , , score]) => score > 5);
  if (!faces.length) return 'FACE_MISSING';
  if (faces.length > 1) return 'FACE_MULTIPLE';
  const [row, column, size] = faces[0];
  if (Math.abs(column / columns - 0.5) > 0.15 || Math.abs(row / rows - 0.5) > 0.18) return 'FACE_CENTER';
  if (size / shortSide < 0.28) return 'FACE_FAR';
  if (size / shortSide > 0.75) return 'FACE_NEAR';
  return 'FACE_READY';
}

self.onmessage = event => {
  try { self.postMessage(classify ? framingHint(event.data) : 'FACE_UNAVAILABLE'); }
  catch { self.postMessage('FACE_UNAVAILABLE'); }
};
loadGuide().catch(() => self.postMessage('FACE_UNAVAILABLE'));
