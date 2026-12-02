export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pad2 = (n) => String(n).padStart(2, '0');

export const EXTENSIONS = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** Baut einen Dateinamen aus der Vorlage, z. B. "webshot-{host}-{date}-{time}". */
export function buildFilename(template, { url = '', title = '', tag = '', date = new Date() } = {}, format = 'png') {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  const values = {
    host: host || 'seite',
    title: title || 'seite',
    tag: tag || 'element',
    date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
    time: `${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`,
  };
  const name = (template || 'webshot-{date}-{time}')
    .replace(/\{(host|title|tag|date|time)\}/g, (_, k) => values[k])
    // Zeichen, die in Dateinamen nicht erlaubt sind
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
    .slice(0, 150);
  return `${name || 'webshot'}.${EXTENSIONS[format] || 'png'}`;
}

/** Hängt bei Serien eine laufende Nummer an: "bild.png" → "bild-2.png". */
export function numberedFilename(filename, n, total) {
  if (total <= 1) return filename;
  const width = String(total).length;
  return filename.replace(/(\.[a-z0-9]+)?$/i, (ext) => `-${String(n).padStart(width, '0')}${ext}`);
}

export function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return `data:${blob.type || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`;
}

export async function dataUrlToBitmap(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  return createImageBitmap(blob);
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
