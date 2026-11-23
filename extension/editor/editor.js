import { DEFAULTS, merge, loadSettings, saveSettings } from '../lib/settings.js';
import { mountControls } from '../lib/controls.js';
import { render, exportBlob, hasMissingArea } from '../lib/render.js';
import { getCapture, listCaptures, deleteCapture, updateCapture } from '../lib/db.js';
import { buildFilename, formatBytes } from '../lib/util.js';
import { hydrateIcons, icon } from '../lib/icons.js';

hydrateIcons();

const $ = (id) => document.getElementById(id);

const state = {
  id: null,
  record: null,
  bitmap: null,
  settings: null,
  canvas: null, // zuletzt gerendertes OffscreenCanvas
  thumbUrls: [],
};

// Einstellungen, die nur die Aufnahme betreffen und beim „Als Standard übernehmen“ erhalten bleiben
const CAPTURE_ONLY = ['afterCapture', 'engine', 'hideFixed', 'delay', 'multi'];

const controls = mountControls($('controls'), structuredClone(DEFAULTS), {
  context: 'editor',
  onChange: (s) => {
    state.settings = s;
    scheduleRender();
    schedulePersist();
  },
});

// ---------------------------------------------------------------------------
// Laden
// ---------------------------------------------------------------------------

function hashParams() {
  return new URLSearchParams(location.hash.slice(1));
}

async function load() {
  const params = hashParams();
  let id = params.get('id');
  const list = await listCaptures();
  renderHistory(list, id);
  if (!id && list.length) id = list[0].id;

  const record = id ? await getCapture(id) : null;
  const has = !!record;
  $('layout').hidden = !has;
  $('top-actions').hidden = !has;
  $('empty').hidden = has;
  $('history-section').hidden = list.length === 0;
  if (!has) {
    $('source').textContent = 'Editor';
    return;
  }

  state.id = id;
  state.record = record;
  state.bitmap?.close();
  state.bitmap = await createImageBitmap(record.raw);
  state.settings = merge(DEFAULTS, record.settings);
  controls.setSettings(state.settings);
  markActive(id);

  const note = params.get('note');
  $('note-text').textContent = note || '';
  $('note').hidden = !note;

  renderSource(record);
  renderInfo(record);
  draw();
}

function renderSource(r) {
  const src = $('source');
  src.replaceChildren();
  let host = '';
  try {
    host = new URL(r.url).hostname;
  } catch {
    host = r.url || '';
  }
  const a = document.createElement('a');
  a.href = r.url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = r.title || host;
  a.title = r.url;
  const hostEl = document.createElement('span');
  hostEl.className = 'host';
  hostEl.textContent = ` · ${host}`;
  src.append(a, hostEl);
  document.title = `WebShot – ${r.title || host}`;
}

function renderInfo(r) {
  const fmt = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const rows = [
    ['Element', r.tag ? Object.assign(document.createElement('code'), { textContent: r.tag }) : '–'],
    ['Aufgenommen', fmt.format(r.createdAt)],
    ['Element-Größe', `${Math.round(r.meta.element.w)} × ${Math.round(r.meta.element.h)} CSS-px`],
    ['Rohbild', `${r.width} × ${r.height} px (${round(r.meta.ratio)}×)`],
  ];
  $('info').replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.append(v);
      return [dt, dd];
    }),
  );
}

const round = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// Rendern
// ---------------------------------------------------------------------------

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    draw();
  });
}

function draw() {
  if (!state.bitmap) return;
  const { canvas, layout } = render(state.bitmap, state.record.meta, state.settings);
  state.canvas = canvas;
  const view = $('preview');
  view.width = canvas.width;
  view.height = canvas.height;
  const ctx = view.getContext('2d');
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.drawImage(canvas, 0, 0);
  applyZoom();

  const parts = [`${canvas.width} × ${canvas.height} px`, state.settings.format.toUpperCase()];
  if (layout.downscaled) parts.push('verkleinert (Canvas-Grenze)');
  if (state.settings.fill === 'page' && hasMissingArea(state.record.meta, state.settings)) {
    parts.push('Abstand größer als aufgenommen → mit Füllfarbe ergänzt');
  }
  $('dims').textContent = parts.join(' · ');
}

let zoom = 'fit';
function applyZoom() {
  const view = $('preview');
  $('viewport').classList.toggle('fit', zoom === 'fit');
  $('viewport').classList.toggle('actual', zoom === 'actual');
  if (zoom === 'actual') {
    // 1 Bildpixel = 1 Gerätepixel
    view.style.width = `${view.width / devicePixelRatio}px`;
    view.style.height = `${view.height / devicePixelRatio}px`;
  } else {
    view.style.width = '';
    view.style.height = '';
  }
  for (const b of document.querySelectorAll('[data-zoom]')) b.classList.toggle('active', b.dataset.zoom === zoom);
}

for (const b of document.querySelectorAll('[data-zoom]')) {
  b.addEventListener('click', () => {
    zoom = b.dataset.zoom;
    applyZoom();
  });
}
$('preview').addEventListener('click', () => {
  zoom = zoom === 'fit' ? 'actual' : 'fit';
  applyZoom();
});

// Bearbeitungen an der Aufnahme speichern, damit sie beim erneuten Öffnen erhalten bleiben
let persistTimer = 0;
function schedulePersist() {
  clearTimeout(persistTimer);
  const id = state.id;
  const settings = structuredClone(state.settings);
  persistTimer = setTimeout(() => updateCapture(id, { settings }).catch(() => {}), 400);
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

async function download() {
  if (!state.canvas) return;
  const s = state.settings;
  const blob = await exportBlob(state.canvas, s.format, s.quality);
  const url = URL.createObjectURL(blob);
  const filename = buildFilename(s.filename, { url: state.record.url, title: state.record.title, tag: state.record.tag, date: new Date(state.record.createdAt) }, s.format);
  try {
    await chrome.downloads.download({ url, filename, saveAs: s.saveAs });
    toast(`Heruntergeladen: ${filename} (${formatBytes(blob.size)})`);
  } catch (e) {
    toast(`Download fehlgeschlagen: ${e.message}`, true);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

async function copy() {
  if (!state.canvas) return;
  try {
    const blob = await exportBlob(state.canvas, 'png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('In die Zwischenablage kopiert');
  } catch (e) {
    toast(`Kopieren fehlgeschlagen: ${e.message}`, true);
  }
}

$('download').addEventListener('click', download);
$('copy').addEventListener('click', copy);

$('make-default').addEventListener('click', async () => {
  const stored = await loadSettings();
  const next = structuredClone(state.settings);
  for (const k of CAPTURE_ONLY) next[k] = stored[k];
  await saveSettings(next);
  toast('Als Standard für neue Aufnahmen gespeichert');
});

$('revert').addEventListener('click', async () => {
  // Einstellungen, mit denen die Aufnahme ursprünglich gemacht wurde
  const original = state.record.originalSettings || state.record.settings;
  state.settings = merge(DEFAULTS, original);
  controls.setSettings(state.settings);
  schedulePersist();
  draw();
});

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || !state.canvas) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range';
  if (e.key === 's') {
    e.preventDefault();
    download();
  } else if (e.key === 'c' && !typing && !getSelection()?.toString()) {
    e.preventDefault();
    copy();
  }
});

let toastTimer = 0;
function toast(text, isError = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

// ---------------------------------------------------------------------------
// Verlauf
// ---------------------------------------------------------------------------

function relTime(ts) {
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60) return 'gerade eben';
  if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std.`;
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'short' }).format(ts);
}

function renderHistory(list, activeId) {
  for (const u of state.thumbUrls) URL.revokeObjectURL(u);
  state.thumbUrls = [];
  const strip = $('history');
  strip.replaceChildren(
    ...list.map((r) => {
      const url = URL.createObjectURL(r.raw);
      state.thumbUrls.push(url);
      let host = '';
      try {
        host = new URL(r.url).hostname.replace(/^www\./, '');
      } catch {}

      const item = document.createElement('div');
      item.className = 'thumb';
      item.dataset.id = r.id;
      item.role = 'listitem';
      item.tabIndex = 0;
      item.title = `${r.title || host}\n${r.tag || ''}`;

      const imgWrap = document.createElement('div');
      imgWrap.className = 'img checker';
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      imgWrap.append(img);

      const meta = document.createElement('div');
      meta.className = 'meta';
      const b = document.createElement('b');
      b.textContent = host || r.title || 'Aufnahme';
      const sub = document.createElement('span');
      sub.textContent = `${r.tag || 'Element'} · ${relTime(r.createdAt)}`;
      meta.append(b, sub);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.title = 'Aus dem Verlauf löschen';
      del.setAttribute('aria-label', 'Aus dem Verlauf löschen');
      del.append(icon('x', 13));
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteCapture(r.id);
        if (r.id === state.id) {
          state.id = null;
          location.hash = '';
        }
        load();
      });

      const open = () => {
        if (r.id !== state.id) location.hash = new URLSearchParams({ id: r.id }).toString();
      };
      item.addEventListener('click', open);
      item.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open()));
      item.append(imgWrap, meta, del);
      return item;
    }),
  );
  markActive(activeId);
}

function markActive(id) {
  for (const n of $('history').children) n.classList.toggle('active', n.dataset.id === id);
}

window.addEventListener('hashchange', load);

chrome.commands
  ?.getAll()
  .then((cmds) => {
    const sc = cmds.find((c) => c.name === 'start-picker')?.shortcut;
    if (sc) $('empty-shortcut').textContent = sc;
  })
  .catch(() => {});

load();
