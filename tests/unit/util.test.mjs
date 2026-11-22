import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFilename, numberedFilename, bytesToBase64, base64ToBytes } from '../../extension/lib/util.js';

const date = new Date(2026, 10, 22, 9, 5, 7);

test('buildFilename ersetzt Platzhalter', () => {
  const name = buildFilename('shot-{host}-{tag}-{date}-{time}', { url: 'https://www.example.com/a', tag: 'div.card', date }, 'png');
  assert.equal(name, 'shot-example.com-div.card-2026-11-22-09-05-07.png');
});

test('buildFilename entfernt unzulässige Zeichen', () => {
  const name = buildFilename('{title}', { title: 'A/B: "Test" <1>?', date }, 'jpeg');
  assert.equal(name, 'A-B- -Test- -1-.jpg');
});

test('buildFilename hat sinnvolle Rückfallwerte', () => {
  assert.equal(buildFilename('', { date }, 'webp'), 'webshot-2026-11-22-09-05-07.webp');
  assert.equal(buildFilename('{host}', { url: 'kaputt', date }, 'png'), 'seite.png');
  assert.equal(buildFilename('...', { date }, 'png'), 'webshot.png');
});

test('numberedFilename nummeriert Serien', () => {
  assert.equal(numberedFilename('bild.png', 1, 1), 'bild.png');
  assert.equal(numberedFilename('bild.png', 2, 3), 'bild-2.png');
  assert.equal(numberedFilename('bild.png', 4, 12), 'bild-04.png');
  assert.equal(numberedFilename('bild', 1, 2), 'bild-1');
});

test('Base64 hin und zurück', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
});
