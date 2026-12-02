// End-to-End-Tests im echten Chrome.
//
//   npm run test:e2e                 alle Fälle
//   ONLY=A,K npm run test:e2e        nur ausgewählte Fälle
//   HEADFUL=1 npm run test:e2e       mit sichtbarem Fenster
//   CHROME_PATH=... npm run test:e2e eigener Chrome-Pfad
//
// Die Erweiterung wird in eine Testkopie kopiert, die Hostzugriff und die debugger-Berechtigung
// direkt erhält (statt activeTab-Geste bzw. optionaler Berechtigung).

import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const extSrc = path.resolve(here, '../../extension');
const siteDir = path.join(here, 'site');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webshot-e2e-'));

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = {
    win32: [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    ],
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] || [];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Chrome nicht gefunden – bitte CHROME_PATH setzen.');
  return found;
}

// --- Testkopie der Erweiterung ---------------------------------------------
const extDir = path.join(outDir, 'ext');
fs.cpSync(extSrc, extDir, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
mf.host_permissions = ['<all_urls>'];
mf.permissions.push('debugger');
delete mf.optional_permissions;
fs.writeFileSync(path.join(extDir, 'manifest.json'), JSON.stringify(mf, null, 2));

// --- Testseite ------------------------------------------------------------------
const server = http
  .createServer((req, res) => {
    const f = path.join(siteDir, path.normalize(req.url.split('?')[0]));
    if (!f.startsWith(siteDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(f));
  })
  .listen(0);
const PORT = server.address().port;

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: !process.env.HEADFUL,
  pipe: true,
  enableExtensions: true,
  args: ['--window-size=1100,800', '--no-first-run', '--no-default-browser-check'],
  defaultViewport: null,
});

const results = [];
const check = (name, cond, detail = '') => {
  results.push([cond ? 'PASS' : 'FAIL', name, detail]);
  console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : detail);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const run = (k) => !only || only.includes(k);

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };
const PAD20 = { top: 20, right: 20, bottom: 20, left: 20 };

try {
  const extId = await browser.installExtension(extDir);
  console.log(`Erweiterung ${extId}, Chrome ${await browser.version()}`);

  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 700, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:${PORT}/test.html`);

  const ctl = await browser.newPage();
  await ctl.goto(`chrome-extension://${extId}/popup/popup.html`);
  await page.bringToFront();
  const tabId = await ctl.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url?.startsWith('http://localhost'))?.id);

  const setSettings = (s) => ctl.evaluate((s) => chrome.storage.local.set({ settings: s }), s);
  const send = (msg) => ctl.evaluate((tabId, msg) => chrome.runtime.sendMessage({ ...msg, tabId }), tabId, msg);
  const captureCount = () => ctl.evaluate(async () => (await (await import('/lib/db.js')).listCaptures()).length);
  // Downloads landen im normalen Download-Ordner; die Tests prüfen und löschen sie über chrome.downloads.
  const downloadsSince = (t0) =>
    ctl.evaluate(async (t0) => {
      for (let i = 0; i < 50; i++) {
        const items = await chrome.downloads.search({ startedAfter: new Date(t0).toISOString() });
        if (items.length && items.every((d) => d.state !== 'in_progress')) return items.map((d) => ({ id: d.id, name: d.filename.split(/[\\/]/).pop(), state: d.state }));
        await new Promise((r) => setTimeout(r, 200));
      }
      return [];
    }, t0);
  const removeDownloads = (items) =>
    ctl.evaluate(async (ids) => {
      for (const id of ids) {
        await chrome.downloads.removeFile(id).catch(() => {});
        await chrome.downloads.erase({ id });
      }
    }, items.map((d) => d.id));
  const waitEditor = () => browser.waitForTarget((t) => t.url().includes('/editor/editor.html'), { timeout: 30000 });

  async function openedEditor(targetPromise) {
    const ed = await (await targetPromise).page();
    await ed.waitForFunction(() => document.getElementById('preview').width > 0 && !document.getElementById('layout').hidden, { timeout: 15000 });
    await wait(250);
    return ed;
  }

  async function captureSelector(selector, settings) {
    await setSettings({ afterCapture: 'editor', ...settings });
    await page.bringToFront();
    const target = waitEditor();
    const res = await send({ type: 'webshot:capture-selector', selector });
    if (!res?.ok) throw new Error('Aufnahme fehlgeschlagen: ' + res?.error);
    return openedEditor(target);
  }

  async function startPicker(settings, { move = true } = {}) {
    await setSettings({ afterCapture: 'editor', padding: ZERO, fill: 'page', ...settings });
    await page.bringToFront();
    if (move) await page.mouse.move(5, 690);
    const r = await send({ type: 'webshot:start-picker' });
    if (!r?.ok) throw new Error('Auswahlmodus: ' + r?.error);
    await wait(100);
  }

  const shadowText = (host, sel) => page.evaluate((host, sel) => document.querySelector(host)?.shadowRoot.querySelector(sel)?.textContent ?? null, host, sel);
  const px = (ed, x, y) => ed.evaluate((x, y) => Array.from(document.getElementById('preview').getContext('2d').getImageData(x, y, 1, 1).data), x, y);
  const size = (ed) => ed.evaluate(() => [document.getElementById('preview').width, document.getElementById('preview').height]);
  const near = (a, b, tol = 12) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
  const RED = [255, 0, 0, 255];
  const GREEN = [0, 255, 0, 255];
  const YELLOW = [255, 255, 0, 255];
  const WHITE = [255, 255, 255, 255];
  const stripes = async (ed) => {
    const bad = [];
    for (let y = 10; y < 2500; y += 37) {
      if (y % 100 < 3 || y % 100 > 97) continue;
      const expected = Math.floor(y / 100) % 2 === 0 ? [0, 0, 0, 255] : WHITE;
      const p = await px(ed, 150, y);
      if (!near(p, expected, 20)) bad.push([y, p]);
    }
    return bad;
  };
  let ed, s, r;

  // ---------------------------------------------------------------- Phase 1
  if (run('A')) {
    ed = await captureSelector('#box', { padding: PAD20, fill: 'page' });
    s = await size(ed);
    check('A Größe 240×140', s[0] === 240 && s[1] === 140, JSON.stringify(s));
    check('A Abstand zeigt Seite (grün)', near(await px(ed, 5, 5), GREEN));
    check('A Element rot', near(await px(ed, 120, 70), RED));
    check('A Elementkante pixelgenau', near(await px(ed, 20, 20), RED) && near(await px(ed, 19, 19), GREEN));
    await ed.close();
  }

  if (run('B')) {
    ed = await captureSelector('#box', {
      padding: { top: 10, right: 30, bottom: 10, left: 30 },
      paddingLinked: false,
      fill: 'color',
      fillColor: '#ffff00',
      frame: { enabled: true, margin: 40, background: 'color', color: '#ffffff' },
      shadow: { enabled: true, blur: 20, offsetY: 8, opacity: 0.5 },
      radius: 12,
    });
    s = await size(ed);
    check('B Größe 340×200', s[0] === 340 && s[1] === 200, JSON.stringify(s));
    check('B Füllfarbe gelb', near(await px(ed, 45, 90), YELLOW));
    check('B Element rot', near(await px(ed, 170, 100), RED));
    check('B Rand weiß', near(await px(ed, 2, 2), WHITE));
    const shadowPx = await px(ed, 170, 170);
    check('B Schatten unter dem Block', shadowPx[0] < 240, JSON.stringify(shadowPx));
    check('B abgerundete Ecke', near(await px(ed, 41, 41), WHITE, 30), JSON.stringify(await px(ed, 41, 41)));
    await ed.close();
  }

  if (run('C')) {
    await page.evaluate(() => window.scrollTo(0, 300));
    ed = await captureSelector('#tall', { padding: ZERO, fill: 'page', hideFixed: 'all' });
    s = await size(ed);
    check('C Größe 300×2500 (gekachelt)', s[0] === 300 && s[1] === 2500, JSON.stringify(s));
    const bad = await stripes(ed);
    check('C Streifen ohne Nähte/Header', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
    check('C Scrollposition wiederhergestellt', (await page.evaluate(() => scrollY)) === 300);
    check('C fixierter Header wieder sichtbar', await page.evaluate(() => getComputedStyle(document.getElementById('fixed')).visibility === 'visible'));
    await ed.close();
  }

  if (run('D')) {
    await page.evaluate(() => window.scrollTo(0, 0));
    ed = await captureSelector('#edge', { padding: PAD20, fill: 'page', fillColor: '#ffffff', hideFixed: 'all' });
    s = await size(ed);
    check('D Größe 90×90', s[0] === 90 && s[1] === 90, JSON.stringify(s));
    check('D außerhalb des Dokuments weiß', near(await px(ed, 5, 5), WHITE));
    check('D Element magenta', near(await px(ed, 30, 30), [255, 0, 255, 255]));
    check('D rechter Abstand Seite', near(await px(ed, 80, 45), GREEN));
    await ed.close();
  }

  if (run('E')) {
    await page.evaluate(() => window.scrollTo(0, 100));
    ed = await captureSelector('#box', { padding: PAD20, fill: 'page', engine: 'hd', scale: 2, hideFixed: 'all' });
    s = await size(ed);
    check('E HD Größe 480×280', s[0] === 480 && s[1] === 280, JSON.stringify(s));
    check('E HD Abstand grün', near(await px(ed, 10, 10), GREEN));
    check('E HD Element rot', near(await px(ed, 240, 140), RED));
    check('E HD Kante', near(await px(ed, 40, 40), RED) && near(await px(ed, 38, 38), GREEN));
    const note = await ed.evaluate(() => (document.getElementById('note').hidden ? '' : document.getElementById('note').textContent));
    check('E HD ohne Rückfall', !note, note);
    await ed.close();
  }

  if (run('F')) {
    ed = await captureSelector('#tall', { padding: ZERO, fill: 'page', engine: 'hd', scale: 1, hideFixed: 'all' });
    s = await size(ed);
    check('F HD langes Element 300×2500', s[0] === 300 && s[1] === 2500, JSON.stringify(s));
    const bad = await stripes(ed);
    check('F HD Streifen', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
    await ed.close();
  }

  if (run('G')) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await startPicker();
    await page.mouse.move(150, 420);
    await wait(150);
    const label = await shadowText('webshot-picker', '.label');
    check('G Label zeigt Link', /a#lnk/.test(label || '') && /120 × 40/.test(label || ''), label);
    await page.keyboard.press('ArrowUp');
    await wait(100);
    check('G ↑ wählt body', /^body/.test((await shadowText('webshot-picker', '.label')) || ''));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    await wait(150);
    check('G + erhöht Abstand auf 8', /Abstand 8 px/.test((await shadowText('webshot-picker', '.hud')) || ''));
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await wait(100);
    const target = waitEditor();
    await page.mouse.click(150, 420);
    ed = await openedEditor(target);
    s = await size(ed);
    check('G Link aufgenommen 120×40', s[0] === 120 && s[1] === 40, JSON.stringify(s));
    check('G Seite nicht navigiert', page.url().includes('localhost'), page.url());
    check('G Overlay entfernt', await page.evaluate(() => !document.querySelector('webshot-picker')));
    check('G Element gelb', near(await px(ed, 10, 30), YELLOW));
    await ed.close();
  }

  if (run('H')) {
    await startPicker();
    await page.mouse.move(200, 200);
    await wait(150);
    await page.keyboard.press('h');
    check('H Element ausgeblendet', await page.evaluate(() => getComputedStyle(document.getElementById('box')).visibility === 'hidden'));
    await page.keyboard.press('Escape');
    await wait(100);
    check('H nach Esc wiederhergestellt', await page.evaluate(() => getComputedStyle(document.getElementById('box')).visibility === 'visible'));
    check('H Overlay nach Esc weg', await page.evaluate(() => !document.querySelector('webshot-picker')));
  }

  if (run('I')) {
    await setSettings({ afterCapture: 'download', padding: { top: 8, right: 8, bottom: 8, left: 8 }, fill: 'color', format: 'jpeg', filename: 'test-{host}-{tag}' });
    await page.bringToFront();
    const t0 = Date.now() - 1000;
    await send({ type: 'webshot:capture-selector', selector: '#box' });
    let toastText = '';
    for (let i = 0; i < 40 && !/Gespeichert/.test(toastText); i++) {
      await wait(150);
      toastText = (await shadowText('webshot-toast', '.toast')) || '';
    }
    check('I Hinweis angezeigt', /Gespeichert/.test(toastText), toastText);
    const items = await downloadsSince(t0);
    check('I Download mit Dateiname', items.length === 1 && items[0].name === 'test-localhost-div#box.jpg' && items[0].state === 'complete', JSON.stringify(items));
    await removeDownloads(items);
  }

  if (run('J')) {
    r = await send({ type: 'webshot:capture-selector', selector: '##x' });
    check('J ungültiger Selektor', !r.ok && /Ungültiger/.test(r.error), r.error);
    r = await send({ type: 'webshot:capture-selector', selector: '.missing' });
    check('J Selektor ohne Treffer', !r.ok && /Kein Element/.test(r.error), r.error);
  }

  // ---------------------------------------------------------------- Phase 2
  if (run('K')) {
    // Drag-Shot über #box (100,150 200×100): erkennt Vordergrund-Element automatisch
    await page.evaluate(() => window.scrollTo(0, 0));
    await startPicker();
    await page.mouse.move(90, 140);
    await page.mouse.down();
    await page.mouse.move(200, 200, { steps: 5 });
    await page.mouse.move(310, 260, { steps: 5 });
    await wait(100);
    const label = await shadowText('webshot-picker', '.label');
    check('K Drag-Shot erkennt Element', /div#box/.test(label || '') && /200 × 100/.test(label || ''), label);
    const hits = await page.evaluate(() => document.querySelector('webshot-picker').shadowRoot.querySelectorAll('.drag-hit').length);
    check('K Drag-Shot hebt Treffer hervor', hits === 1, String(hits));
    let target = waitEditor();
    await page.mouse.up();
    ed = await openedEditor(target);
    s = await size(ed);
    check('K Element 200×100 aufgenommen', s[0] === 200 && s[1] === 100, JSON.stringify(s));
    check('K Element komplett rot', near(await px(ed, 10, 10), RED) && near(await px(ed, 190, 90), RED));
    check('K kein Klick auf die Seite', page.url().includes('localhost'));
    await ed.close();

    // Alt+Ziehen erzwingt freien Bereich (90,140) → (310,260) = 220×120
    await startPicker();
    await page.keyboard.down('Alt');
    await page.mouse.move(90, 140);
    await page.mouse.down();
    await page.mouse.move(310, 260, { steps: 5 });
    await wait(100);
    const areaLabel = await shadowText('webshot-picker', '.label');
    check('K Alt+Ziehen zeigt Bereichsgröße', /Bereich/.test(areaLabel || '') && /220 × 120/.test(areaLabel || ''), areaLabel);
    target = waitEditor();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    ed = await openedEditor(target);
    s = await size(ed);
    check('K Freier Bereich 220×120', s[0] === 220 && s[1] === 120, JSON.stringify(s));
    check('K Rand grün', near(await px(ed, 5, 5), GREEN));
    check('K Element rot ab (10,10)', near(await px(ed, 10, 10), RED) && near(await px(ed, 9, 9), GREEN));
    await ed.close();
  }

  if (run('L')) {
    // Mehrfachauswahl als ein Bild: #box (100,150 200×100) + #lnk (100,400 120×40) → 200×290
    await startPicker({ multi: 'union' });
    await page.keyboard.down('Shift');
    await page.mouse.click(200, 200);
    await page.keyboard.up('Shift');
    await wait(100);
    const hud = await shadowText('webshot-picker', '.hud');
    check('L HUD zeigt Auswahl', /1 ausgewählt/.test(hud || ''), hud);
    check('L Auswahl markiert', (await page.evaluate(() => document.querySelector('webshot-picker').shadowRoot.querySelectorAll('.sel').length)) === 1);
    const target = waitEditor();
    await page.mouse.click(150, 420); // Klick ohne Shift: hinzufügen und aufnehmen
    ed = await openedEditor(target);
    s = await size(ed);
    check('L gemeinsamer Ausschnitt 200×290', s[0] === 200 && s[1] === 290, JSON.stringify(s));
    check('L oben rot', near(await px(ed, 50, 50), RED));
    check('L unten gelb', near(await px(ed, 50, 270), YELLOW));
    check('L dazwischen Seite', near(await px(ed, 150, 270), GREEN) && near(await px(ed, 50, 180), GREEN));
    await ed.close();
  }

  if (run('M')) {
    // Mehrfachauswahl einzeln: Shift+Klick, Shift+Ziehen, Enter → drei Bilder
    const before = await captureCount();
    await startPicker({ multi: 'separate' });
    await page.keyboard.down('Shift');
    await page.mouse.click(200, 200);
    await page.mouse.click(150, 420);
    await page.mouse.move(750, 300);
    await page.mouse.down();
    await page.mouse.move(810, 340, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await wait(100);
    check('M drei Ziele ausgewählt', /3 ausgewählt/.test((await shadowText('webshot-picker', '.hud')) || ''));
    await page.keyboard.press('Backspace');
    await wait(50);
    check('M Rücktaste entfernt letztes Ziel', /2 ausgewählt/.test((await shadowText('webshot-picker', '.hud')) || ''));
    await page.keyboard.down('Shift');
    await page.mouse.move(750, 300);
    await page.mouse.down();
    await page.mouse.move(810, 340, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const target = waitEditor();
    await page.keyboard.press('Enter');
    ed = await openedEditor(target);
    const after = await captureCount();
    check('M drei Aufnahmen im Verlauf', after - before === 3, `${before} → ${after}`);
    const sizes = await ed.evaluate(async () => (await (await import('/lib/db.js')).listCaptures()).slice(0, 3).map((c) => [c.meta.element.w, c.meta.element.h, c.tag]));
    check('M richtige Größen', JSON.stringify(sizes) === JSON.stringify([[60, 40, 'bereich'], [120, 40, 'a#lnk'], [200, 100, 'div#box']]), JSON.stringify(sizes));
    const note = await ed.evaluate(() => document.getElementById('note').textContent);
    check('M Hinweis auf Serie', /3 Bilder/.test(note), note);
    await ed.close();
  }

  if (run('N')) {
    // Serie herunterladen → nummerierte Dateien
    const t0 = Date.now() - 1000;
    await startPicker({ multi: 'separate', afterCapture: 'download', format: 'png', filename: 'serie' });
    await page.keyboard.down('Shift');
    await page.mouse.click(200, 200);
    await page.mouse.click(150, 420);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Enter');
    await wait(2500);
    const items = await downloadsSince(t0);
    const names = items.map((d) => d.name).sort();
    check('N nummerierte Downloads', JSON.stringify(names) === JSON.stringify(['serie-1.png', 'serie-2.png']), JSON.stringify(items));
    await removeDownloads(items);
  }

  if (run('O')) {
    // Timer per Taste T umschalten
    await startPicker({ delay: 0 });
    check('O Timer aus', /Timer aus/.test((await shadowText('webshot-picker', '.hud')) || ''));
    await page.keyboard.press('t');
    await wait(50);
    check('O T → 3 s', /Timer 3 s/.test((await shadowText('webshot-picker', '.hud')) || ''));
    const stored = await ctl.evaluate(async () => (await chrome.storage.local.get('settings')).settings.delay);
    check('O Timer gespeichert', stored === 3, String(stored));
    // Countdown starten und mit Esc abbrechen → keine Aufnahme
    const before = await captureCount();
    await page.mouse.click(200, 200);
    await wait(300);
    check('O Countdown sichtbar', /Aufnahme gleich/.test((await shadowText('webshot-countdown', '.countdown')) || ''));
    await page.keyboard.press('Escape');
    await wait(3500);
    check('O Esc bricht ab', (await captureCount()) === before);
    check('O Countdown entfernt', await page.evaluate(() => !document.querySelector('webshot-countdown')));
  }

  if (run('P')) {
    // Verzögerte Aufnahme per Selektor; Zustand während des Countdowns ändern (wie Hover)
    await page.evaluate(() => (document.getElementById('box').style.background = '#ff0000'));
    await setSettings({ afterCapture: 'editor', padding: ZERO, fill: 'page', delay: 3 });
    await page.bringToFront();
    const t0 = Date.now();
    const target = waitEditor();
    r = await send({ type: 'webshot:capture-selector', selector: '#box' });
    check('P Popup bekommt sofort Antwort', r.ok && Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
    await wait(1000);
    await page.evaluate(() => (document.getElementById('box').style.background = '#0000ff'));
    ed = await openedEditor(target);
    const elapsed = Date.now() - t0;
    check('P wartet ≥ 3 s', elapsed >= 3000, `${elapsed} ms`);
    check('P Zustand nach Wartezeit aufgenommen (blau)', near(await px(ed, 100, 50), [0, 0, 255, 255]), JSON.stringify(await px(ed, 100, 50)));
    await page.evaluate(() => (document.getElementById('box').style.background = ''));
    await ed.close();
  }

  if (run('V')) {
    // Bereich innerhalb eines Links aufziehen: der nachfolgende Klick darf den Link nicht auslösen
    await page.evaluate(() => window.scrollTo(0, 0));
    await startPicker();
    await page.mouse.move(110, 410);
    await page.mouse.down();
    await page.mouse.move(200, 430, { steps: 5 });
    const target = waitEditor();
    await page.mouse.up();
    ed = await openedEditor(target);
    s = await size(ed);
    check('V Bereich im Link 90×20', s[0] === 90 && s[1] === 20, JSON.stringify(s));
    await wait(500);
    check('V Link nicht ausgelöst', page.url().startsWith('http://localhost'), page.url());
    await ed.close();
  }

  // ------------------------------------------------- Menüs & Überlagerungen
  const menuUrl = `http://localhost:${PORT}/menu.html`;
  let onMenuPage = false;
  async function menuPage() {
    if (!onMenuPage) {
      await page.goto(menuUrl);
      onMenuPage = true;
    }
    await page.bringToFront();
    await page.evaluate(() => {
      window.closeMenu();
      window.clicks = 0;
      window.scrollTo(0, 0);
    });
    await page.mouse.move(900, 600);
  }
  const openMenu = async () => {
    await page.click('#open-btn');
    await wait(150);
  };
  const shown = (id) => page.evaluate((id) => getComputedStyle(document.getElementById(id)).display !== 'none', id);
  const BLUE = [37, 99, 235, 255];
  const isBlurred = (p) => p[0] > 60 && p[0] < 200 && Math.abs(p[0] - p[1]) < 6; // Streifen 0/255 → mittleres Grau
  const isSharp = (p) => p[0] < 30 || p[0] > 225;

  if (run('Q')) {
    // Menü ist offen; Auswahl der Hintergrund-Ebene (Blur) hinter dem Menü
    await menuPage();
    await openMenu();
    check('Q Menü offen', await shown('menu'));
    await startPicker({}, { move: false });
    await page.mouse.move(360, 260);
    await wait(150);
    check('Q Menü bleibt beim Start des Auswahlmodus offen', await shown('menu'));
    check('Q Fokus bleibt erhalten', await page.evaluate(() => document.activeElement?.id === 'menu-btn'));
    let label = await shadowText('webshot-picker', '.label');
    check('Q Label zeigt das Menü', /div#menu/.test(label || ''), label);
    await page.keyboard.press('Tab');
    await wait(100);
    label = await shadowText('webshot-picker', '.label');
    check('Q Tab wählt die Ebene dahinter (Hintergrund)', /div#backdrop/.test(label || '') && /Ebene 2\/2/.test(label || ''), label);
    const rect = await page.evaluate(() => {
      const r = document.getElementById('backdrop').getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    const target = waitEditor();
    await page.mouse.click(360, 260);
    ed = await openedEditor(target);
    s = await size(ed);
    check('Q Hintergrund-Ebene aufgenommen', Math.abs(s[0] - rect[0]) <= 1 && Math.abs(s[1] - rect[1]) <= 1, `${JSON.stringify(s)} vs ${JSON.stringify(rect)}`);
    check('Q Blur im Bild', isBlurred(await px(ed, 5, 5)), JSON.stringify(await px(ed, 5, 5)));
    check('Q Menü im Bild', near(await px(ed, 500, 260), BLUE, 30), JSON.stringify(await px(ed, 500, 260)));
    await ed.close();
  }

  if (run('R')) {
    // Menü selbst aufnehmen: Blur-Hintergrund im Abstand muss erhalten bleiben
    await menuPage();
    await openMenu();
    ed = await captureSelector('#menu', { padding: { top: 30, right: 30, bottom: 30, left: 30 }, fill: 'page' });
    s = await size(ed);
    check('R Menü mit Abstand 360×260', s[0] === 360 && s[1] === 260, JSON.stringify(s));
    check('R Blur im Abstand erhalten', isBlurred(await px(ed, 5, 5)), JSON.stringify(await px(ed, 5, 5)));
    check('R Menü blau', near(await px(ed, 180, 40), BLUE, 30), JSON.stringify(await px(ed, 180, 40)));
    await ed.close();

    // Ausdrücklich „ausblenden“: Überlagerung verschwindet
    await menuPage();
    await openMenu();
    ed = await captureSelector('#menu', { padding: { top: 30, right: 30, bottom: 30, left: 30 }, fill: 'page', hideFixed: 'all' });
    check('R „Ausblenden“ entfernt den Blur wieder', isSharp(await px(ed, 5, 5)), JSON.stringify(await px(ed, 5, 5)));
    await ed.close();
  }

  if (run('S')) {
    // Drag-Shot über offenes Menü: wählt das Vordergrund-Menü (#menu 300×200), nicht den Hintergrund
    await menuPage();
    await openMenu();
    await startPicker({}, { move: false });
    await page.mouse.move(300, 200);
    await page.mouse.down();
    await page.mouse.move(700, 500, { steps: 6 });
    await wait(100);
    const menuLabel = await shadowText('webshot-picker', '.label');
    check('S Drag-Shot erkennt Vordergrund-Menü', /div#menu/.test(menuLabel || ''), menuLabel);
    let target = waitEditor();
    await page.mouse.up();
    ed = await openedEditor(target);
    s = await size(ed);
    check('S Menü 300×200 aufgenommen', s[0] === 300 && s[1] === 200, JSON.stringify(s));
    check('S Menü blau', near(await px(ed, 150, 40), BLUE, 30), JSON.stringify(await px(ed, 150, 40)));
    await ed.close();

    // Verdeckter Button hinter dem Backdrop wird NICHT als Vordergrund-Element gewählt
    await menuPage();
    await openMenu();
    await startPicker({}, { move: false });
    await page.mouse.move(20, 180);
    await page.mouse.down();
    await page.mouse.move(180, 260, { steps: 5 });
    await wait(100);
    const occludedLabel = await shadowText('webshot-picker', '.label');
    check('S Verdecktes Element hinter Backdrop ignoriert', /Bereich/.test(occludedLabel || ''), occludedLabel);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.keyboard.press('Escape');

    // Alt+Ziehen über offenes Menü: freier Bereich 400×300 mit Blur und Menü
    await menuPage();
    await openMenu();
    await startPicker({}, { move: false });
    await page.keyboard.down('Alt');
    await page.mouse.move(300, 200);
    await page.mouse.down();
    await page.mouse.move(700, 500, { steps: 6 });
    target = waitEditor();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    ed = await openedEditor(target);
    s = await size(ed);
    check('S Alt+Ziehen Bereich 400×300', s[0] === 400 && s[1] === 300, JSON.stringify(s));
    check('S Blur im Bild', isBlurred(await px(ed, 5, 5)), JSON.stringify(await px(ed, 5, 5)));
    check('S Menü im Bild', near(await px(ed, 100, 60), BLUE, 30), JSON.stringify(await px(ed, 100, 60)));
    await ed.close();
  }

  if (run('T')) {
    // Hover-Menü darf beim Start des Auswahlmodus nicht zuklappen und muss wählbar sein
    await menuPage();
    await page.mouse.move(60, 60);
    await wait(150);
    check('T Hover-Menü öffnet', await shown('hm-menu'));
    await startPicker({}, { move: false });
    await wait(300);
    check('T Hover-Menü bleibt im Auswahlmodus offen', await shown('hm-menu'));
    await page.mouse.move(60, 100, { steps: 4 });
    await wait(150);
    const label = await shadowText('webshot-picker', '.label');
    check('T Menüpunkt wählbar', /a#hm1/.test(label || ''), label);
    const target = waitEditor();
    await page.mouse.click(60, 100);
    ed = await openedEditor(target);
    s = await size(ed);
    check('T Menüpunkt aufgenommen 160×40', s[0] === 160 && s[1] === 40, JSON.stringify(s));
    check('T Menüpunkt grün', near(await px(ed, 80, 20), [0, 170, 0, 255], 20), JSON.stringify(await px(ed, 80, 20)));
    await ed.close();
  }

  if (run('U')) {
    // Leertaste im Auswahlmodus darf den fokussierten Button der Seite nicht auslösen
    await menuPage();
    await openMenu();
    await startPicker({}, { move: false });
    await page.mouse.move(360, 260);
    await wait(100);
    const target = waitEditor();
    await page.keyboard.press('Space');
    ed = await openedEditor(target);
    await ed.close();
    check('U Leertaste löst keinen Klick auf der Seite aus', (await page.evaluate(() => window.clicks)) === 0, String(await page.evaluate(() => window.clicks)));
  }

  if (onMenuPage) {
    await page.goto(`http://localhost:${PORT}/test.html`);
    onMenuPage = false;
  }

  if (run('W')) {
    // Standardverhalten: automatisch in die Zwischenablage kopieren + Toast mit Editor-Button (kein automatisches Öffnen)
    await page.evaluate(() => window.scrollTo(0, 0));
    await setSettings({ padding: ZERO, fill: 'page' }); // afterCapture nicht gesetzt → Standard 'clipboard'
    await page.bringToFront();
    const editorsBefore = (await browser.targets()).filter((t) => t.url().includes('/editor/editor.html')).length;
    await send({ type: 'webshot:capture-selector', selector: '#box' });
    let toastText = '';
    for (let i = 0; i < 40 && !/Zwischenablage/.test(toastText); i++) {
      await wait(150);
      toastText = (await shadowText('webshot-toast', '.toast')) || '';
    }
    check('W Toast bestätigt Zwischenablage', /In die Zwischenablage kopiert/.test(toastText), toastText);
    const editorsAfter = (await browser.targets()).filter((t) => t.url().includes('/editor/editor.html')).length;
    check('W Editor öffnet sich nicht automatisch', editorsAfter === editorsBefore, `${editorsBefore} → ${editorsAfter}`);
    const btnText = await shadowText('webshot-toast', '.toast-btn');
    check('W Toast bietet Editor-Button', /Im Editor öffnen/.test(btnText || ''), btnText);
    const target = waitEditor();
    await page.evaluate(() => document.querySelector('webshot-toast')?.shadowRoot.querySelector('.toast-btn')?.click());
    ed = await openedEditor(target);
    s = await size(ed);
    check('W Klick auf Toast öffnet Editor mit Aufnahme', s[0] === 200 && s[1] === 100 && near(await px(ed, 100, 50), RED), JSON.stringify(s));
    check('W Toast nach Klick entfernt', await page.evaluate(() => !document.querySelector('webshot-toast')));
    await ed.close();
  }

  if (run('X')) {
    // Drag-Shot über mehrere Vordergrund-Elemente (#box + #lnk): wählt beide aus
    await page.evaluate(() => window.scrollTo(0, 0));
    await startPicker({ multi: 'union' });
    await page.mouse.move(80, 130);
    await page.mouse.down();
    await page.mouse.move(320, 460, { steps: 6 });
    await wait(100);
    const label = await shadowText('webshot-picker', '.label');
    check('X Drag-Shot erkennt 2 Elemente', /2 Elemente/.test(label || '') && /200 × 290/.test(label || ''), label);
    const hits = await page.evaluate(() => document.querySelector('webshot-picker').shadowRoot.querySelectorAll('.drag-hit').length);
    check('X beide Elemente hervorgehoben', hits === 2, String(hits));
    const target = waitEditor();
    await page.mouse.up();
    ed = await openedEditor(target);
    s = await size(ed);
    check('X gemeinsamer Ausschnitt 200×290', s[0] === 200 && s[1] === 290, JSON.stringify(s));
    check('X oben rot (#box)', near(await px(ed, 50, 50), RED));
    check('X unten gelb (#lnk)', near(await px(ed, 50, 270), YELLOW));
    await ed.close();
  }

  if (run('UI')) {
    // Bildschirmfotos der Oberfläche (hell/dunkel) zur Sichtkontrolle: Ausgabeordner siehe letzte Zeile.
    await setSettings({});
    await ctl.setViewport({ width: 380, height: 700 });
    await ctl.bringToFront();
    for (const scheme of ['light', 'dark']) {
      await ctl.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      for (const tab of ['padding', 'style', 'export', 'capture']) {
        await ctl.evaluate((t) => localStorage.setItem('webshot.tab.popup', t), tab);
        await ctl.reload();
        await wait(300);
        await ctl.evaluate(() => {
          document.getElementById('pick').disabled = false;
          document.getElementById('error').hidden = true;
          document.body.classList.remove('has-error');
        });
        await ctl.screenshot({ path: path.join(outDir, `popup-${tab}-${scheme}.png`) });
      }
    }
    await ctl.evaluate(() => localStorage.setItem('webshot.tab.popup', 'padding'));

    // Editor mit einer gestalteten Aufnahme
    await page.evaluate(() => window.scrollTo(0, 0));
    ed = await captureSelector('#box', {
      padding: { top: 24, right: 24, bottom: 24, left: 24 },
      fill: 'color',
      fillColor: '#ffffff',
      radius: 14,
      frame: { enabled: true, margin: 56, background: 'sky', color: '#f1f5f9' },
      shadow: { enabled: true, blur: 40, offsetY: 16, opacity: 0.35 },
    });
    await ed.setViewport({ width: 1360, height: 860 });
    for (const scheme of ['light', 'dark']) {
      await ed.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      await wait(300);
      await ed.screenshot({ path: path.join(outDir, `editor-${scheme}.png`) });
    }
    await ed.evaluate(() => localStorage.setItem('webshot.tab.editor', 'style'));
    await ed.reload();
    await wait(600);
    await ed.screenshot({ path: path.join(outDir, 'editor-style-dark.png') });
    await ed.evaluate(() => localStorage.setItem('webshot.tab.editor', 'padding'));
    await ed.close();

    // Auswahlmodus: Hilfeleiste, Mehrfachauswahl, Bereich
    await startPicker();
    await page.keyboard.down('Shift');
    await page.mouse.click(200, 200);
    await page.keyboard.up('Shift');
    await page.mouse.move(380, 320);
    await page.mouse.down();
    await page.mouse.move(720, 520, { steps: 4 });
    await wait(100);
    await page.screenshot({ path: path.join(outDir, 'picker.png') });
    await page.keyboard.press('Escape'); // bricht nur das Aufziehen ab
    await page.mouse.up();
    await page.mouse.move(150, 420);
    await page.keyboard.press('?');
    await wait(150);
    await page.screenshot({ path: path.join(outDir, 'picker-help.png') });
    await page.keyboard.press('Escape'); // beendet den Auswahlmodus

    // Countdown und Hinweis
    await startPicker({ delay: 5 });
    await page.mouse.click(200, 200);
    await wait(1600);
    await page.screenshot({ path: path.join(outDir, 'countdown.png') });
    await page.keyboard.press('Escape');
    await wait(300);
    const t0 = Date.now() - 1000;
    await setSettings({ afterCapture: 'download', padding: ZERO, fill: 'page', delay: 0 });
    await send({ type: 'webshot:capture-selector', selector: '#box' });
    for (let i = 0; i < 40 && !(await shadowText('webshot-toast', '.toast')); i++) await wait(100);
    await page.screenshot({ path: path.join(outDir, 'toast.png') });
    await removeDownloads(await downloadsSince(t0));
  }
} catch (e) {
  console.error('FEHLER', e);
  results.push(['FAIL', 'Ausnahme', String(e)]);
} finally {
  await browser.close().catch(() => {});
  server.close();
  const failed = results.filter((r) => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} bestanden · Ausgaben: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
