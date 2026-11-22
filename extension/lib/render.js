// Bildaufbau: Element + Abstand + Ecken + Rahmen + Hintergrund + Schatten.
// Läuft im Service Worker und im Editor (OffscreenCanvas in beiden Umgebungen).

import { GRADIENTS } from './settings.js';

// Chrome-Grenzen für Canvas-Größen
export const MAX_DIMENSION = 16384;
export const MAX_AREA = 16384 * 16384 * 0.95;

/**
 * @typedef {object} CaptureMeta
 * @property {number} ratio  Pixel im Rohbild je CSS-Pixel
 * @property {{w:number,h:number}} region  aufgenommener Bereich in CSS-Pixeln
 * @property {{x:number,y:number,w:number,h:number}} element  Element innerhalb des Bereichs (CSS-Pixel)
 */

/** Ausgabe-Pixel je CSS-Pixel. */
export function outputScale(meta, settings) {
  const s = settings.scale === 'auto' ? meta.ratio : Number(settings.scale);
  return Number.isFinite(s) && s > 0 ? s : meta.ratio;
}

/** Berechnet alle Maße in Ausgabe-Pixeln. */
export function computeLayout(meta, settings) {
  let S = outputScale(meta, settings);
  const build = (S) => {
    const p = settings.padding;
    const pad = {
      top: Math.round(Math.max(0, p.top) * S),
      right: Math.round(Math.max(0, p.right) * S),
      bottom: Math.round(Math.max(0, p.bottom) * S),
      left: Math.round(Math.max(0, p.left) * S),
    };
    const ew = Math.max(1, Math.round(meta.element.w * S));
    const eh = Math.max(1, Math.round(meta.element.h * S));
    const innerW = ew + pad.left + pad.right;
    const innerH = eh + pad.top + pad.bottom;
    const margin = settings.frame.enabled ? Math.round(Math.max(0, settings.frame.margin) * S) : 0;
    return {
      S,
      pad,
      ew,
      eh,
      innerW,
      innerH,
      margin,
      width: innerW + margin * 2,
      height: innerH + margin * 2,
    };
  };
  let layout = build(S);
  // Zu groß für eine Canvas? Dann proportional verkleinern.
  const f = Math.min(
    1,
    MAX_DIMENSION / layout.width,
    MAX_DIMENSION / layout.height,
    Math.sqrt(MAX_AREA / (layout.width * layout.height)),
  );
  if (f < 1) {
    S = S * f * 0.999;
    layout = build(S);
    layout.downscaled = true;
  }
  return layout;
}

function paintBackground(ctx, w, h, frame) {
  const bg = frame.background;
  if (bg === 'transparent') return;
  if (bg === 'color') {
    ctx.fillStyle = frame.color;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const stops = GRADIENTS[bg] || GRADIENTS.sky;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, stops[0]);
  g.addColorStop(1, stops[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Zeichnet das fertige Bild.
 * @param {ImageBitmap} source  Rohbild des aufgenommenen Bereichs
 * @param {CaptureMeta} meta
 * @param {object} settings
 * @returns {{canvas: OffscreenCanvas, layout: object}}
 */
export function render(source, meta, settings) {
  const L = computeLayout(meta, settings);
  const { S, pad, ew, eh, innerW, innerH, margin } = L;
  const canvas = new OffscreenCanvas(L.width, L.height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const radius = Math.min(Math.max(0, settings.radius) * S, innerW / 2, innerH / 2);

  // 1. Hintergrund des äußeren Rands
  if (settings.frame.enabled) paintBackground(ctx, L.width, L.height, settings.frame);

  // 2. Schatten: Form außerhalb der Canvas zeichnen, nur der Schatten wird hineinverschoben.
  //    So bleibt der Schatten auch unter transparenten Bereichen unsichtbar.
  if (settings.frame.enabled && settings.shadow.enabled && settings.shadow.opacity > 0) {
    const off = L.width + innerW + 100;
    ctx.save();
    ctx.shadowColor = `rgba(15, 23, 42, ${Math.min(1, Math.max(0, settings.shadow.opacity))})`;
    ctx.shadowBlur = Math.max(0, settings.shadow.blur) * S;
    ctx.shadowOffsetX = off;
    ctx.shadowOffsetY = settings.shadow.offsetY * S;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.roundRect(margin - off, margin, innerW, innerH, radius);
    ctx.fill();
    ctx.restore();
    // Unter dem Block den Schatten wieder ausstanzen (wichtig bei transparenten Füllungen)
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.roundRect(margin, margin, innerW, innerH, radius);
    ctx.fill();
    ctx.restore();
    // Hintergrund an dieser Stelle wiederherstellen
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    paintBackground(ctx, L.width, L.height, settings.frame);
    ctx.restore();
  }

  // 3. Inhalt (Element + Abstand) mit abgerundeten Ecken
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(margin, margin, innerW, innerH, radius);
  ctx.clip();

  const k = S / meta.ratio; // Rohbild-Pixel → Ausgabe-Pixel
  const ex = margin + pad.left;
  const ey = margin + pad.top;

  if (settings.fill === 'color' || settings.fill === 'page') {
    if (settings.fill === 'color' || hasMissingArea(meta, settings)) {
      ctx.fillStyle = settings.fillColor;
      ctx.fillRect(margin, margin, innerW, innerH);
    }
  }

  if (settings.fill === 'page') {
    // Gesamten aufgenommenen Bereich so platzieren, dass das Element bei (ex, ey) liegt.
    const ox = ex - meta.element.x * S;
    const oy = ey - meta.element.y * S;
    ctx.drawImage(source, 0, 0, source.width, source.height, ox, oy, source.width * k, source.height * k);
  } else {
    const sx = meta.element.x * meta.ratio;
    const sy = meta.element.y * meta.ratio;
    const sw = Math.min(meta.element.w * meta.ratio, source.width - sx);
    const sh = Math.min(meta.element.h * meta.ratio, source.height - sy);
    if (sw > 0 && sh > 0) ctx.drawImage(source, sx, sy, sw, sh, ex, ey, ew * (sw / (meta.element.w * meta.ratio)), eh * (sh / (meta.element.h * meta.ratio)));
  }
  ctx.restore();

  // 4. Rahmen
  if (settings.border.width > 0) {
    const lw = settings.border.width * S;
    ctx.save();
    ctx.lineWidth = lw;
    ctx.strokeStyle = settings.border.color;
    ctx.beginPath();
    ctx.roundRect(margin + lw / 2, margin + lw / 2, innerW - lw, innerH - lw, Math.max(0, radius - lw / 2));
    ctx.stroke();
    ctx.restore();
  }

  return { canvas, layout: L };
}

/** Ragt der gewünschte Abstand über den aufgenommenen Bereich hinaus? */
export function hasMissingArea(meta, settings) {
  const p = settings.padding;
  const e = meta.element;
  const eps = 0.5;
  return (
    p.left > e.x + eps ||
    p.top > e.y + eps ||
    p.right > meta.region.w - (e.x + e.w) + eps ||
    p.bottom > meta.region.h - (e.y + e.h) + eps
  );
}

/** Exportiert die Canvas im gewünschten Format. JPEG bekommt einen weißen Hintergrund. */
export async function exportBlob(canvas, format = 'png', quality = 0.92) {
  const type = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  let target = canvas;
  if (type === 'image/jpeg') {
    target = new OffscreenCanvas(canvas.width, canvas.height);
    const ctx = target.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(canvas, 0, 0);
  }
  return target.convertToBlob(type === 'image/png' ? { type } : { type, quality });
}
