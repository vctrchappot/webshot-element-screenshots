import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, merge } from '../../extension/lib/settings.js';
import { computeLayout, hasMissingArea, outputScale } from '../../extension/lib/render.js';

const meta = { ratio: 2, region: { w: 240, h: 140 }, element: { x: 20, y: 20, w: 200, h: 100 } };
const settings = (patch = {}) => merge(DEFAULTS, { ...structuredClone(DEFAULTS), ...patch });

test('merge ergänzt fehlende Werte und verwirft unbekannte Schlüssel', () => {
  const s = merge(DEFAULTS, { padding: { top: 4 }, unknown: 1, frame: { enabled: true } });
  assert.equal(s.padding.top, 4);
  assert.equal(s.padding.left, DEFAULTS.padding.left);
  assert.equal(s.frame.enabled, true);
  assert.equal(s.frame.margin, DEFAULTS.frame.margin);
  assert.equal('unknown' in s, false);
});

test('merge verwirft Werte mit falschem Typ, erlaubt aber Zahl oder "auto" für scale', () => {
  assert.equal(merge(DEFAULTS, { radius: 'groß' }).radius, DEFAULTS.radius);
  assert.equal(merge(DEFAULTS, { scale: 3 }).scale, 3);
  assert.equal(merge(DEFAULTS, { scale: 'auto' }).scale, 'auto');
  assert.equal(merge(DEFAULTS, null).delay, 0);
  assert.equal(merge(DEFAULTS, { multi: 'separate' }).multi, 'separate');
});

test('afterCapture: Vorgabe clipboard, andere gültige Werte bleiben', () => {
  assert.equal(DEFAULTS.afterCapture, 'clipboard');
  assert.equal(merge(DEFAULTS, { afterCapture: 'editor' }).afterCapture, 'editor');
  assert.equal(merge(DEFAULTS, { afterCapture: 'download' }).afterCapture, 'download');
});

test('hideFixed: Vorgabe auto, gültige Werte bleiben, alter Wahrheitswert wird verworfen', () => {
  assert.equal(DEFAULTS.hideFixed, 'auto');
  assert.equal(merge(DEFAULTS, { hideFixed: 'all' }).hideFixed, 'all');
  assert.equal(merge(DEFAULTS, { hideFixed: 'none' }).hideFixed, 'none');
  assert.equal(merge(DEFAULTS, { hideFixed: true }).hideFixed, 'auto');
});

test('outputScale: auto = Pixeldichte der Aufnahme', () => {
  assert.equal(outputScale(meta, settings({ scale: 'auto' })), 2);
  assert.equal(outputScale(meta, settings({ scale: 3 })), 3);
});

test('computeLayout: Abstand und Rand in Ausgabe-Pixeln', () => {
  const L = computeLayout(meta, settings({ scale: 1, padding: { top: 10, right: 20, bottom: 30, left: 40 }, frame: { ...DEFAULTS.frame, enabled: true, margin: 50 } }));
  assert.equal(L.ew, 200);
  assert.equal(L.innerW, 200 + 20 + 40);
  assert.equal(L.innerH, 100 + 10 + 30);
  assert.equal(L.width, 260 + 100);
  assert.equal(L.height, 140 + 100);
});

test('computeLayout verkleinert Bilder über der Canvas-Grenze', () => {
  const huge = { ratio: 1, region: { w: 1000, h: 40000 }, element: { x: 0, y: 0, w: 1000, h: 40000 } };
  const L = computeLayout(huge, settings({ scale: 1, padding: { top: 0, right: 0, bottom: 0, left: 0 } }));
  assert.ok(L.downscaled);
  assert.ok(L.height <= 16384, `Höhe ${L.height}`);
});

test('hasMissingArea erkennt Abstand über den aufgenommenen Bereich hinaus', () => {
  assert.equal(hasMissingArea(meta, settings({ padding: { top: 20, right: 20, bottom: 20, left: 20 } })), false);
  assert.equal(hasMissingArea(meta, settings({ padding: { top: 21, right: 20, bottom: 20, left: 20 } })), true);
});
