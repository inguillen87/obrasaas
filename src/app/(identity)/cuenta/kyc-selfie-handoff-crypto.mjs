import {inspectPhoto} from './field-media-preparation.mjs';

const MAX_PHOTO_BYTES = 1024 * 1024;
const GCM_TAG_BYTES = 16;
const INGEST_LIMITS = {maxOriginalBytes: MAX_PHOTO_BYTES, maxDimension: 12000, maxPixels: 24_000_000};
const FRAGMENT_PREFIX = '#kyc-selfie=1.';
const isId = value => typeof value === 'string' && value.length === 36 &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

function encode(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(parts.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(value, minBytes, maxBytes) {
  if (typeof value !== 'string' || value.length < Math.ceil(minBytes * 4 / 3) ||
      value.length > Math.ceil(maxBytes * 4 / 3) || value.length % 4 === 1 ||
      /[^a-zA-Z0-9_-]/.test(value)) throw new Error('Formato de transferencia inválido.');
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  // Reject nonzero pad bits, including alternate encodings of a key or token.
  if (bytes.length < minBytes || bytes.length > maxBytes || encode(bytes) !== value) {
    throw new Error('Formato de transferencia inválido.');
  }
  return bytes;
}

export async function createHandoffKey() {
  if (!globalThis.crypto?.subtle) throw new Error('Tu navegador no permite el traspaso cifrado.');
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try { return encode(bytes); } finally { bytes.fill(0); }
}

export function makeHandoffFragment({id, token, key}) {
  if (!isId(id)) throw new Error('Referencia de transferencia inválida.');
  decode(token, 32, 32).fill(0);
  decode(key, 32, 32).fill(0);
  return FRAGMENT_PREFIX + [id, token, key].join('.');
}

export function parseHandoffFragment(hash) {
  if (typeof hash !== 'string' || hash.length !== FRAGMENT_PREFIX.length + 124 || !hash.startsWith(FRAGMENT_PREFIX)) return null;
  const [id, token, key] = hash.slice(FRAGMENT_PREFIX.length).split('.');
  try {
    if (makeHandoffFragment({id, token, key}) !== hash) return null;
    return {id, token, key};
  } catch { return null; }
}

function parameters(id, iv) {
  if (!isId(id)) throw new Error('Referencia de transferencia inválida.');
  const additionalData = new TextEncoder().encode('ObraSaaS/selfie-handoff/v1/image/jpeg/' + id);
  return {name: 'AES-GCM', iv, additionalData, tagLength: 128};
}

async function importKey(value, usage) {
  const bytes = decode(value, 32, 32);
  try { return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [usage]); }
  finally { bytes.fill(0); }
}

async function inspectJpeg(file, bytes) {
  if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) {
    throw new Error('El traspaso requiere la selfie JPEG tomada con la cámara.');
  }
  await inspectPhoto(file, INGEST_LIMITS);
}

export async function encryptHandoffSelfie({id, key, file}) {
  if (!(file instanceof Blob) || file.type !== 'image/jpeg' || !file.size || file.size > MAX_PHOTO_BYTES) {
    throw new Error('La selfie debe ser JPEG y pesar hasta 1 MiB.');
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algorithm = parameters(id, iv);
  const secret = await importKey(key, 'encrypt');
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    await inspectJpeg(file, bytes);
    const ciphertext = await crypto.subtle.encrypt(algorithm, secret, bytes);
    return {v: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext))};
  } finally { bytes.fill(0); }
}

export async function decryptHandoffSelfie({id, key, envelope}) {
  if (!envelope || envelope.v !== 1 || Object.keys(envelope).length !== 3 ||
      !['v', 'iv', 'ciphertext'].every(field => Object.hasOwn(envelope, field))) {
    throw new Error('Formato de transferencia inválido.');
  }
  const algorithm = parameters(id, decode(envelope.iv, 12, 12));
  const ciphertext = decode(envelope.ciphertext, GCM_TAG_BYTES + 1, MAX_PHOTO_BYTES + GCM_TAG_BYTES);
  const secret = await importKey(key, 'decrypt');
  let bytes;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt(algorithm, secret, ciphertext));
    const file = new File([bytes], 'selfie.jpg', {type: 'image/jpeg'});
    await inspectJpeg(file, bytes);
    return file;
  } catch { throw new Error('No pudimos abrir esta selfie. Volvé a tomarla desde el celular.'); }
  finally { bytes?.fill(0); }
}
