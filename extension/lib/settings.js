// Standardwerte und Persistenz der Einstellungen.

export const DEFAULTS = Object.freeze({
  padding: { top: 16, right: 16, bottom: 16, left: 16 },
  paddingLinked: true,
  /** 'page' = Seiteninhalt, 'color' = Füllfarbe, 'transparent' */
  fill: 'page',
  fillColor: '#ffffff',
  radius: 0,
  border: { width: 0, color: '#cbd5e1' },
  frame: {
    enabled: false,
    margin: 48,
    /** 'transparent' | 'color' | Name eines Verlaufs aus GRADIENTS */
    background: 'sky',
    color: '#f1f5f9',
  },
  shadow: { enabled: true, blur: 40, offsetY: 16, opacity: 0.3 },
  /** 'auto' (Pixeldichte des Bildschirms) oder 1–4 */
  scale: 'auto',
  /** 'png' | 'jpeg' | 'webp' */
  format: 'png',
  quality: 0.92,
  filename: 'webshot-{host}-{date}-{time}',
  saveAs: false,
  /** 'clipboard' | 'editor' | 'download' */
  afterCapture: 'clipboard',
  /** 'standard' | 'hd' */
  engine: 'standard',
  /** Fixierte/klebende Elemente: 'auto' = nur bei zusammengesetzten Bildern ausblenden, 'all' = immer, 'none' = nie */
  hideFixed: 'auto',
  /** Verzögerung vor der Aufnahme in Sekunden (für Hover-Zustände) */
  delay: 0,
  /** Mehrere Ziele: 'union' = ein gemeinsames Bild, 'separate' = ein Bild pro Ziel */
  multi: 'union',
});

export const GRADIENTS = Object.freeze({
  sky: ['#38bdf8', '#6366f1'],
  sunset: ['#fb923c', '#ec4899'],
  mint: ['#34d399', '#06b6d4'],
  lilac: ['#c084fc', '#f472b6'],
  slate: ['#e2e8f0', '#94a3b8'],
  night: ['#1e293b', '#475569'],
});

const KEY = 'settings';

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Tiefe Zusammenführung: Werte aus `value` überschreiben `base`, unbekannte Schlüssel fallen weg. */
export function merge(base, value) {
  if (!isPlainObject(value)) return structuredClone(base);
  const out = {};
  for (const [k, def] of Object.entries(base)) {
    const v = value[k];
    if (isPlainObject(def)) out[k] = merge(def, v);
    else if (v === undefined || (typeof def !== 'object' && typeof v !== typeof def && !(k === 'scale'))) out[k] = def;
    else out[k] = v;
  }
  return out;
}

export async function loadSettings() {
  const stored = await chrome.storage.local.get(KEY);
  return merge(DEFAULTS, stored[KEY]);
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ [KEY]: merge(DEFAULTS, settings) });
}

export async function resetSettings() {
  await chrome.storage.local.remove(KEY);
  return structuredClone(DEFAULTS);
}
