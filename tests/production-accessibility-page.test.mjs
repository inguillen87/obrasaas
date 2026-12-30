import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PUBLIC_SITE_PATHS,publicPageMetadata} from '../src/app/public-site-metadata.mjs';
import {legacyBoundaryKind} from '../src/lib/legacy-access-boundary.js';
const read=path=>readFileSync(new URL('../src/app/'+path,import.meta.url),'utf8');
const page=read('accesibilidad/page.js'),preferences=read('accesibilidad/preferences.js'),layout=read('layout.js'),globals=read('globals.css');
test('la página es pública, figura en el sitio y se enlaza desde la portada y las páginas de información',()=>{
 assert.ok(PUBLIC_SITE_PATHS.includes('/accesibilidad'));assert.match(publicPageMetadata('/accesibilidad').title,/^Accesibilidad \| ObraSaaS$/);
 assert.equal(legacyBoundaryKind('/accesibilidad','GET'),'public');assert.notEqual(legacyBoundaryKind('/accesibilidad/otra','GET'),'public');
 assert.match(read('page.js'),/<Link href="\/accesibilidad">Accesibilidad /);assert.match(read('legal/legal-page.js'),/\['\/accesibilidad', 'Accesibilidad'\]/);
});
test('las preferencias viven en el navegador y se aplican antes de pintar',()=>{
 assert.match(layout,/localStorage\.getItem\('obrasaas:accesibilidad'\)/);assert.match(layout,/<script dangerouslySetInnerHTML=\{\{ __html: ACCESSIBILITY_BOOT \}\} \/>/);assert.match(layout,/suppressHydrationWarning/);
 assert.match(preferences,/const KEY='obrasaas:accesibilidad'/);assert.doesNotMatch(preferences,/fetch\(|cookie|sendBeacon/);
 for(const attribute of ['data-texto','data-menos-movimiento','data-enlaces-subrayados']){assert.ok(layout.includes(attribute),attribute);assert.ok(preferences.includes(attribute),attribute);assert.ok(globals.includes('html['+attribute),attribute);}
 // Los valores guardados se validan: nada del almacenamiento llega al documento sin pasar por una lista cerrada.
 assert.match(layout,/p\.texto==='grande'\|\|p\.texto==='muy-grande'/);assert.match(preferences,/\['grande','muy-grande'\]\.includes\(value\.texto\)/);
 assert.match(preferences,/role="status" aria-live="polite"/);assert.match(preferences,/<fieldset[^>]*><legend>/);
});
test('la declaración dice cómo se comprobó y qué falta, sin prometer una certificación',()=>{
 assert.match(page,/no contamos con una auditoría externa/);assert.match(page,/Una herramienta automática detecta sólo una parte/);assert.match(page,/Lo que todavía falta/);
 assert.match(page,/LegalEmail subject="ObraSaaS — Accesibilidad"/);assert.doesNotMatch(page,/certificad[oa]s?\b(?! )|100 ?%|totalmente accesible/i);
});
