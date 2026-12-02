// Service Worker: startet den Auswahlmodus, steuert die Aufnahme und gibt das Bild aus.

import { loadSettings } from './lib/settings.js';
import { render, exportBlob, MAX_DIMENSION, MAX_AREA } from './lib/render.js';
import { addCapture } from './lib/db.js';
import { buildFilename, numberedFilename, bytesToBase64, blobToDataUrl, dataUrlToBitmap, base64ToBytes, sleep } from './lib/util.js';

const MENU_ID = 'webshot-pick';

// ---------------------------------------------------------------------------
// Einstiegspunkte
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Element aufnehmen (WebShot)',
      contexts: ['page', 'selection', 'image', 'link', 'video'],
    });
  });
  if (details?.reason === 'update') {
    const data = await chrome.storage.local.get(['settings', 'migratedClipboardDefault']).catch(() => ({}));
    if (!data.migratedClipboardDefault) {
      const patch = { migratedClipboardDefault: true };
      if (data.settings?.afterCapture === 'editor') {
        patch.settings = { ...data.settings, afterCapture: 'clipboard' };
      }
      await chrome.storage.local.set(patch).catch(() => {});
    }
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID && tab?.id) startPicker(tab).catch((e) => flagError(tab.id, e));
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'start-picker') return;
  tab ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (tab?.id) startPicker(tab).catch((e) => flagError(tab.id, e));
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then(
      (res) => sendResponse({ ok: true, ...res }),
      (err) => sendResponse({ ok: false, error: errorText(err) }),
    );
  return true;
});

const handlers = {
  // Popup → Auswahlmodus starten
  async 'webshot:start-picker'({ tabId }) {
    await startPicker(await chrome.tabs.get(tabId));
  },
  // Popup → Element per CSS-Selektor aufnehmen
  async 'webshot:capture-selector'({ tabId, selector }) {
    const tab = await chrome.tabs.get(tabId);
    await ensureInjected(tab);
    const res = await sendToTab(tab.id, { type: 'webshot:select', selector });
    if (!res?.ok) throw new Error(res?.error || 'Element nicht gefunden.');
    // Aufnahme im Hintergrund fortsetzen, damit das Popup sich schließen kann.
    (async () => {
      const { delay } = await loadSettings();
      if (delay > 0) {
        const c = await sendToTab(tab.id, { type: 'webshot:countdown', seconds: delay });
        if (!c?.ok) return; // abgebrochen
      }
      await runCapture(tab, 1);
    })().catch((e) => reportFailure(tab, e));
  },
  // Inhaltsskript → Ziel(e) wurden ausgewählt
  async 'webshot:selected'(msg, sender) {
    runCapture(sender.tab, msg.count || 1).catch((e) => reportFailure(sender.tab, e));
  },
  // Inhaltsskript → Editor für eine Aufnahme öffnen (aus dem Toast)
  async 'webshot:open-editor'({ id, note }, sender) {
    await openEditor(sender.tab, id, note);
  },
};

// ---------------------------------------------------------------------------
// Auswahlmodus
// ---------------------------------------------------------------------------

const RESTRICTED = /^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source|data):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i;

function assertCapturable(tab) {
  if (!tab?.url || RESTRICTED.test(tab.url)) {
    throw new Error('Auf dieser Seite kann Chrome keine Erweiterungen ausführen (z. B. chrome://-Seiten, Web Store).');
  }
}

async function ensureInjected(tab) {
  assertCapturable(tab);
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ['content/picker.js'] });
  } catch (e) {
    if (/file:/.test(tab.url)) {
      throw new Error('Für lokale Dateien bitte unter chrome://extensions bei WebShot „Zugriff auf Datei-URLs zulassen“ aktivieren.');
    }
    throw new Error(`Seite nicht zugänglich: ${errorText(e)}`);
  }
}

async function startPicker(tab) {
  await ensureInjected(tab);
  const settings = await loadSettings();
  const res = await sendToTab(tab.id, { type: 'webshot:pick', settings });
  if (!res?.ok) throw new Error(res?.error || 'Auswahlmodus konnte nicht gestartet werden.');
}

function sendToTab(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
}

// ---------------------------------------------------------------------------
// Aufnahme
// ---------------------------------------------------------------------------

let captureRunning = false;

/**
 * Nimmt die gewählten Ziele auf. Bei mehreren Zielen und Einstellung „Einzeln“
 * entsteht ein Bild pro Ziel, sonst ein gemeinsames Bild.
 */
async function runCapture(tab, count = 1) {
  if (captureRunning) throw new Error('Es läuft bereits eine Aufnahme.');
  captureRunning = true;
  const shots = [];
  try {
    const settings = await loadSettings();
    const margin =
      settings.fill === 'page' ? settings.padding : { top: 0, right: 0, bottom: 0, left: 0 };
    const jobs = settings.multi === 'separate' && count > 1 ? [...Array(count).keys()] : [null];
    const notes = new Set();

    for (const index of jobs) {
      const prep = await sendToTab(tab.id, { type: 'webshot:prepare', margin, hideFixed: settings.hideFixed, index });
      if (!prep?.ok) throw new Error(prep?.error || 'Element konnte nicht vermessen werden.');
      const metrics = prep.metrics;

      let shot = null;
      if (settings.engine === 'hd') {
        try {
          shot = await captureHD(tab, metrics, settings);
        } catch (e) {
          notes.add(`HD-Modus nicht verfügbar (${errorText(e)}) – Standard-Modus verwendet.`);
        }
      }
      if (!shot) shot = await captureStandard(tab, metrics);

      const meta = {
        ratio: shot.ratio,
        region: { w: metrics.region.w, h: metrics.region.h },
        element: metrics.element,
      };
      const raw = await shot.canvas.convertToBlob({ type: 'image/png' });
      const bitmap = await createImageBitmap(raw);
      const id = await addCapture({
        raw,
        meta,
        settings,
        originalSettings: settings,
        url: tab.url,
        title: tab.title,
        tag: metrics.label,
        width: bitmap.width,
        height: bitmap.height,
      });
      shots.push({ id, bitmap, meta, label: metrics.label });
    }

    await sendToTab(tab.id, { type: 'webshot:restore' }).catch(() => {});
    await deliver(tab, shots, settings, [...notes].join(' '));
  } catch (e) {
    await sendToTab(tab.id, { type: 'webshot:restore' }).catch(() => {});
    throw e;
  } finally {
    for (const s of shots) s.bitmap.close();
    captureRunning = false;
    await sendToTab(tab.id, { type: 'webshot:end' }).catch(() => {});
  }
}

async function deliver(tab, shots, settings, note) {
  const action = settings.afterCapture;
  const many = shots.length > 1;
  const seriesNote = many ? `${shots.length} Bilder aufgenommen – alle findest du unten im Verlauf.` : '';
  const combinedNote = [seriesNote, note].filter(Boolean).join(' ');
  const editorAction = { id: shots[0].id, note: combinedNote };

  if (action === 'editor') {
    await openEditor(tab, shots[0].id, combinedNote);
    return;
  }

  if (action === 'clipboard') {
    const { canvas } = render(shots[0].bitmap, shots[0].meta, settings);
    const png = await exportBlob(canvas, 'png');
    const base64 = bytesToBase64(new Uint8Array(await png.arrayBuffer()));
    const res = await sendToTab(tab.id, { type: 'webshot:copy', base64 }).catch((e) => ({ ok: false, error: errorText(e) }));
    if (res?.ok) {
      const msg = many
        ? `1. Bild in die Zwischenablage kopiert (${canvas.width} × ${canvas.height} px)`
        : `In die Zwischenablage kopiert (${canvas.width} × ${canvas.height} px)`;
      await toast(tab.id, msg, 'success', combinedNote, editorAction);
    } else {
      const fallbackNote = [seriesNote, 'Kopieren direkt auf der Seite war nicht möglich – bitte im Editor kopieren.', note].filter(Boolean).join(' ');
      await openEditor(tab, shots[0].id, fallbackNote);
    }
    return;
  }

  // Herunterladen
  const names = [];
  for (const [i, shot] of shots.entries()) {
    const { canvas } = render(shot.bitmap, shot.meta, settings);
    const blob = await exportBlob(canvas, settings.format, settings.quality);
    const base = buildFilename(settings.filename, { url: tab.url, title: tab.title, tag: shot.label }, settings.format);
    const filename = numberedFilename(base, i + 1, shots.length);
    // „Speichern unter“ bei Serien nur einmal fragen wäre nicht möglich → bei Serien direkt speichern
    await chrome.downloads.download({ url: await blobToDataUrl(blob), filename, saveAs: settings.saveAs && !many });
    names.push(filename);
  }
  await toast(tab.id, many ? `${names.length} Bilder gespeichert` : `Gespeichert: ${names[0]}`, 'success', combinedNote, editorAction);
}

async function openEditor(tab, id, note) {
  const params = new URLSearchParams({ id });
  if (note) params.set('note', note);
  const opts = { url: chrome.runtime.getURL(`editor/editor.html#${params}`) };
  if (tab) {
    opts.index = tab.index + 1;
    opts.openerTabId = tab.id;
  }
  await chrome.tabs.create(opts);
}

function toast(tabId, text, kind = 'info', note = '', action = null) {
  return sendToTab(tabId, { type: 'webshot:toast', text, kind, note, action }).catch(() => {});
}

// --- Standard-Modus: captureVisibleTab, bei Bedarf gekachelt --------------

// Chrome erlaubt höchstens 2 captureVisibleTab-Aufrufe pro Sekunde.
let lastCapture = 0;
async function captureVisible(windowId) {
  const wait = lastCapture + 520 - Date.now();
  if (wait > 0) await sleep(wait);
  lastCapture = Date.now();
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return dataUrlToBitmap(dataUrl);
}

function clampRatio(ratio, w, h) {
  const f = Math.min(1, MAX_DIMENSION / (w * ratio), MAX_DIMENSION / (h * ratio), Math.sqrt(MAX_AREA / (w * ratio * h * ratio)));
  return ratio * f;
}

async function captureStandard(tab, m) {
  const { w, h } = m.region;
  const { vw, vh, innerWidth } = m.viewport;
  let canvas = null;
  let ctx = null;
  let ratio = 1; // Rohbild-Pixel je CSS-Pixel (Bildschirm)
  let outRatio = 1; // Ziel-Pixel je CSS-Pixel (ggf. begrenzt)

  const scroll = (x, y) => sendToTab(tab.id, { type: 'webshot:scroll', x, y }).then((r) => {
    if (!r?.ok) throw new Error(r?.error || 'Scrollen fehlgeschlagen.');
    return r.pos; // { cx, cy }: linke obere Ecke des Bereichs im Viewport
  });

  // Zeichnet den sichtbaren Teil des Bereichs, beschränkt auf das Rechteck ab (fromX, fromY).
  const shoot = async (pos, fromX = 0, fromY = 0) => {
    const bmp = await captureVisible(tab.windowId);
    if (!canvas) {
      ratio = bmp.width / innerWidth;
      outRatio = clampRatio(ratio, w, h);
      canvas = new OffscreenCanvas(Math.max(1, Math.round(w * outRatio)), Math.max(1, Math.round(h * outRatio)));
      ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
    }
    const ax0 = Math.max(0, -pos.cx, fromX);
    const ay0 = Math.max(0, -pos.cy, fromY);
    const ax1 = Math.min(w, vw - pos.cx);
    const ay1 = Math.min(h, vh - pos.cy);
    if (ax1 > ax0 && ay1 > ay0) {
      const sx = Math.round((ax0 + pos.cx) * ratio);
      const sy = Math.round((ay0 + pos.cy) * ratio);
      const sw = Math.round((ax1 + pos.cx) * ratio) - sx;
      const sh = Math.round((ay1 + pos.cy) * ratio) - sy;
      const dx = Math.round(ax0 * outRatio);
      const dy = Math.round(ay0 * outRatio);
      const dw = Math.round(ax1 * outRatio) - dx;
      const dh = Math.round(ay1 * outRatio) - dy;
      ctx.drawImage(bmp, sx, sy, sw, sh, dx, dy, dw, dh);
    }
    bmp.close();
    return { ax0, ay0, ax1, ay1 };
  };

  const fullyVisible = (p) => p.cx >= -0.5 && p.cy >= -0.5 && p.cx + w <= vw + 0.5 && p.cy + h <= vh + 0.5;

  // Fall 1: passt in den Viewport → höchstens einmal scrollen, ein Bild.
  if (w <= vw && h <= vh) {
    let pos = await scroll(null, null);
    if (!fullyVisible(pos)) pos = await scroll(m.region.x - (vw - w) / 2, m.region.y - (vh - h) / 2);
    if (fullyVisible(pos)) {
      await shoot(pos);
      return { canvas, ratio: outRatio };
    }
  }

  // Fall 2: kacheln. Zeilenweise von oben nach unten, innerhalb der Zeile von links nach rechts.
  const targetX = (x) => (w <= vw ? m.region.x - (vw - w) / 2 : m.region.x + x);
  const targetY = (y) => (h <= vh ? m.region.y - (vh - h) / 2 : m.region.y + y);
  let y = 0;
  let guard = 0;
  while (y < h - 0.5 && guard++ < 500) {
    let x = 0;
    let rowBottom = Infinity;
    while (x < w - 0.5 && guard++ < 500) {
      const pos = await scroll(targetX(x), targetY(y));
      const vis = await shoot(pos, x, y);
      if (vis.ay1 <= y || vis.ax1 <= x) break; // kein Fortschritt (Seite lässt sich nicht weiter scrollen)
      rowBottom = Math.min(rowBottom, vis.ay1);
      x = vis.ax1;
    }
    if (!Number.isFinite(rowBottom) || rowBottom <= y) break;
    y = rowBottom;
  }
  if (!canvas) throw new Error('Das Element ist nicht sichtbar.');
  return { canvas, ratio: outRatio };
}

// --- HD-Modus: Chrome DevTools Protocol --------------------------------------

async function captureHD(tab, m, settings) {
  const granted = await chrome.permissions.contains({ permissions: ['debugger'] });
  if (!granted) throw new Error('Berechtigung fehlt');
  const { w, h } = m.region;
  let scale = settings.scale === 'auto' ? m.dpr : Number(settings.scale);
  scale = clampRatio(scale || 1, w, h);

  const target = { tabId: tab.id };
  await chrome.debugger.attach(target, '1.3');
  try {
    // Dokument-Koordinaten; captureBeyondViewport erlaubt Bereiche außerhalb des Sichtbaren.
    const res = await chrome.debugger.sendCommand(target, 'Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: m.region.x, y: m.region.y, width: w, height: h, scale },
    });
    const bitmap = await createImageBitmap(new Blob([base64ToBytes(res.data)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const ratio = bitmap.width / w;
    bitmap.close();
    return { canvas, ratio };
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Fehler
// ---------------------------------------------------------------------------

function errorText(e) {
  return (e && (e.message || String(e))) || 'Unbekannter Fehler';
}

async function reportFailure(tab, e) {
  console.error('[WebShot]', e);
  if (!tab?.id) return;
  await toast(tab.id, `Aufnahme fehlgeschlagen: ${errorText(e)}`, 'error');
  flagError(tab.id);
}

function flagError(tabId, e) {
  if (e) console.warn('[WebShot]', e);
  chrome.action.setBadgeBackgroundColor({ color: '#dc2626', tabId }).catch(() => {});
  chrome.action.setBadgeText({ text: '!', tabId }).catch(() => {});
  setTimeout(() => chrome.action.setBadgeText({ text: '', tabId }).catch(() => {}), 4000);
  if (e) chrome.action.setTitle({ title: `WebShot – ${errorText(e)}`, tabId }).catch(() => {});
}
