// Inhaltsskript: Auswahlmodus, Vermessen, Scrollen, Zwischenablage, Hinweise.
// Wird per chrome.scripting.executeScript bei Bedarf in die Seite geladen (nur Hauptframe).

(() => {
  if (window.__webshotPicker) return;
  window.__webshotPicker = true;

  const S = {
    active: false,
    settings: null,
    hover: null, // aktuell hervorgehobenes Element
    pointerEl: null, // Element direkt unter dem Mauszeiger
    downStack: [], // für ↓ nach ↑
    layers: [], // Elemente übereinander unter dem Mauszeiger (oberstes zuerst)
    help: false, // ausführliche Tastenübersicht
    selection: [], // gewählte Ziele: { node } oder { doc: {x,y,w,h} } (aufgezogener Bereich)
    captureItems: [], // Ziele der laufenden Aufnahme
    elementLocal: null, // Position des Ziels innerhalb des Aufnahmebereichs
    drag: null, // laufendes Aufziehen eines Bereichs
    suppressClick: false,
    mouse: { x: -1, y: -1 },
    userHidden: [], // per „H“ ausgeblendet
    autoHidden: [], // fixierte Elemente während der Aufnahme
    savedScroll: null,
    savedStyles: [],
  };

  const frames = (n = 2) =>
    new Promise((resolve) => {
      const step = () => (n-- <= 0 ? resolve() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // -------------------------------------------------------------------------
  // Overlay (Shadow DOM, Stile über CSSOM → unabhängig von der CSP der Seite)
  // -------------------------------------------------------------------------

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .pad, .box, .label, .sel, .drag, .drag-hit, .hud, .countdown { position: fixed; pointer-events: none; }
    .pad, .box, .label, .drag { display: none; }

    .pad { border: 1px dashed rgba(112,138,255,.85); background: rgba(112,138,255,.07); border-radius: 3px; }
    .box { outline: 1.5px solid #6c86ff; outline-offset: -1px; background: rgba(108,134,255,.15); border-radius: 2px;
      box-shadow: 0 0 0 4px rgba(108,134,255,.14); }

    .label { font: 500 12px/1 "Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
      letter-spacing: -.005em; color: #f4f4f8; background: rgba(22,23,27,.94); padding: 6px 9px; border-radius: 7px; white-space: nowrap;
      box-shadow: 0 6px 18px rgba(0,0,0,.28), 0 0 0 1px rgba(255,255,255,.07); max-width: calc(100vw - 16px); overflow: hidden; text-overflow: ellipsis; }
    .label .dim { color: #a9b6ff; margin-left: 9px; font-weight: 450; font-variant-numeric: tabular-nums; }

    .sel { outline: 1.5px solid #f5a524; outline-offset: -1px; background: rgba(245,165,36,.14); border-radius: 2px; }
    .sel b { position: absolute; left: -1px; top: -1px; transform: translateY(-100%); background: #f5a524; color: #1a1305;
      font: 700 11px/1 "Segoe UI",system-ui,sans-serif; padding: 3px 6px; border-radius: 5px 5px 0 0; }

    .drag { border: 1.5px solid #6c86ff; background: rgba(108,134,255,.12); border-radius: 2px; box-shadow: 0 0 0 100vmax rgba(10,12,24,.3); }
    .drag-hit { outline: 2px solid #38bdf8; outline-offset: -1px; background: rgba(56,189,248,.16); border-radius: 3px;
      box-shadow: 0 0 0 3px rgba(56,189,248,.14); }

    .hud { left: 0; right: 0; margin: 0 auto; width: max-content; bottom: 18px; display: flex; flex-wrap: wrap; justify-content: center; align-items: center;
      gap: 2px; max-width: calc(100vw - 32px); padding: 5px;
      font: 12px/1 "Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif; letter-spacing: -.005em; color: #b9bcc8;
      background: rgba(20,21,25,.9); -webkit-backdrop-filter: blur(18px) saturate(1.5); backdrop-filter: blur(18px) saturate(1.5);
      border-radius: 14px; box-shadow: 0 14px 40px rgba(0,0,0,.38), 0 0 0 1px rgba(255,255,255,.09), inset 0 1px 0 rgba(255,255,255,.06); }
    .hud.top { top: 18px; bottom: auto; }
    .hud .brand { display: inline-flex; align-items: center; gap: 7px; padding: 0 10px 0 8px; font-weight: 650; color: #fff; }
    .hud .dot { width: 8px; height: 8px; border-radius: 50%; background: linear-gradient(135deg,#38bdf8,#6366f1); box-shadow: 0 0 0 3px rgba(99,102,241,.25); }
    .hud .item { display: inline-flex; align-items: center; gap: 6px; padding: 7px 7px; border-radius: 9px; white-space: nowrap; }
    .hud .sep { width: 1px; height: 16px; margin: 0 4px; background: rgba(255,255,255,.1); }
    .hud .val { color: #fff; font-weight: 600; font-variant-numeric: tabular-nums; }
    .hud .count { padding: 4px 9px; border-radius: 999px; font-weight: 650; color: #1a1305; background: #f5a524; margin: 0 2px; }
    .hud .help { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; margin-top: 3px; padding-top: 5px; border-top: 1px solid rgba(255,255,255,.08); }
    kbd { display: inline-block; min-width: 19px; padding: 3px 5px; border-radius: 5px; text-align: center; color: #e9eaf0;
      font: 500 10.5px/12px ui-monospace,"SF Mono","Cascadia Mono",Consolas,monospace;
      background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 1px 0 rgba(255,255,255,.06); }

    .countdown { top: 18px; right: 18px; display: flex; align-items: center; gap: 12px; padding: 8px 18px 8px 8px; border-radius: 999px;
      font: 13px/1.3 "Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif; letter-spacing: -.005em; color: #f1f2f6;
      background: rgba(20,21,25,.92); -webkit-backdrop-filter: blur(18px) saturate(1.5); backdrop-filter: blur(18px) saturate(1.5);
      box-shadow: 0 14px 40px rgba(0,0,0,.38), 0 0 0 1px rgba(255,255,255,.09); animation: pop .2s cubic-bezier(.2,.7,.2,1); }
    .countdown .dial { position: relative; width: 38px; height: 38px; display: grid; place-items: center; }
    .countdown svg { position: absolute; inset: 0; transform: rotate(-90deg); }
    .countdown .track { fill: none; stroke: rgba(255,255,255,.14); stroke-width: 3; }
    .countdown .prog { fill: none; stroke: #7a8cff; stroke-width: 3; stroke-linecap: round; stroke-dasharray: 94.25; stroke-dashoffset: 0;
      animation: ring var(--t, 3s) linear forwards; }
    .countdown .n { position: relative; font: 650 15px/1 "Segoe UI",system-ui,sans-serif; font-variant-numeric: tabular-nums; }
    .countdown small { display: block; margin-top: 2px; color: #9a9eab; font-size: 11.5px; }
    @keyframes ring { to { stroke-dashoffset: 94.25; } }

    .toast { position: fixed; pointer-events: auto; right: 18px; bottom: 18px; display: flex; align-items: flex-start; gap: 11px; max-width: min(420px, calc(100vw - 36px)); padding: 11px 14px 11px 12px;
      font: 13px/1.4 "Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif; letter-spacing: -.005em; color: #f4f4f8;
      background: rgba(20,21,25,.93); -webkit-backdrop-filter: blur(18px) saturate(1.5); backdrop-filter: blur(18px) saturate(1.5);
      border-radius: 14px; box-shadow: 0 14px 40px rgba(0,0,0,.38), 0 0 0 1px rgba(255,255,255,.09); animation: pop .22s cubic-bezier(.2,.7,.2,1); }
    .toast .ic { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: #fff; background: #5b6cf0; }
    .toast.success .ic { background: #1fa463; }
    .toast.error .ic { background: #e5484d; }
    .toast .ic svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .toast .body { display: grid; gap: 2px; padding-top: 2px; flex: 1; min-width: 0; }
    .toast .note { color: #9a9eab; font-size: 12px; }
    .toast .toast-btn { appearance: none; border: 0; border-radius: 8px; padding: 6px 11px; margin-top: 7px; width: fit-content;
      font: 600 12px/1.2 "Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
      color: #cfd8ff; background: rgba(108,134,255,.22); box-shadow: inset 0 0 0 1px rgba(108,134,255,.38);
      cursor: pointer; transition: background .15s, color .15s; }
    .toast .toast-btn:hover { background: #6c86ff; color: #fff; }
    .toast .toast-btn:focus-visible { outline: 2px solid #8ea2ff; outline-offset: 2px; }
    .toast .toast-close { appearance: none; flex: none; border: 0; background: transparent; color: #8b8f9e; padding: 4px; margin: -2px -4px -2px 2px;
      border-radius: 6px; cursor: pointer; display: grid; place-items: center; line-height: 1; transition: color .15s, background .15s; }
    .toast .toast-close:hover { color: #fff; background: rgba(255,255,255,.1); }
    .toast .toast-close svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
    @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  `;
  let sheet = null;
  function styleSheet() {
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
    }
    return sheet;
  }

  function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    check: 'M20 6 9 17l-5-5',
    alert: 'M12 8v5M12 17h.01',
    info: 'M12 11v5M12 7.5h.01',
    close: 'M18 6 6 18M6 6l12 12',
  };
  function svgIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICON_PATHS[name] || ICON_PATHS.info);
    svg.append(path);
    return svg;
  }

  function createHost(name) {
    const host = document.createElement(name);
    host.style.cssText =
      'all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; display: block !important;';
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [styleSheet()];
    document.documentElement.appendChild(host);
    return { host, root };
  }

  let ui = null;

  function mountUI() {
    if (ui) return;
    const { host, root } = createHost('webshot-picker');
    const pad = el('div', 'pad');
    const box = el('div', 'box');
    const label = el('div', 'label');
    const hud = el('div', 'hud');
    const sels = el('div');
    const drag = el('div', 'drag');
    const dragHits = el('div');
    root.append(sels, pad, box, drag, dragHits, label, hud);
    ui = { host, root, sels, pad, box, drag, dragHits, label, hud };
    renderHud();
  }

  function unmountUI() {
    ui?.host.remove();
    ui = null;
  }

  function hint(key, text) {
    const s = el('span', 'item');
    for (const k of key.split(' ')) s.append(el('kbd', null, k));
    s.append(text);
    return s;
  }

  function paddingText() {
    const p = S.settings.padding;
    return p.top === p.right && p.top === p.bottom && p.top === p.left
      ? `${p.top} px`
      : `${p.top} / ${p.right} / ${p.bottom} / ${p.left} px`;
  }

  function renderHud() {
    if (!ui) return;
    const n = S.selection.length;
    const brand = el('span', 'brand');
    brand.append(el('i', 'dot'), 'WebShot');

    const padInfo = hint('+ −', 'Abstand ');
    padInfo.append(el('span', 'val', paddingText()));
    const timer = hint('T', 'Timer ');
    timer.append(el('span', 'val', S.settings.delay ? `${S.settings.delay} s` : 'aus'));

    const help = el('div', 'help');
    help.append(
      hint('↑ ↓', 'Eltern / Kind'),
      hint('← →', 'Nachbarn'),
      hint('Shift Tab', 'Ebene davor'),
      hint('Alt Ziehen', 'Freier Bereich'),
      hint('H', 'Ausblenden'),
      hint('U', 'Zurückholen'),
      hint('⌫', 'Auswahl entfernen'),
      hint('Enter', 'Aufnehmen'),
      hint('?', 'Hilfe schließen'),
      hint('Esc', 'Beenden'),
    );

    ui.hud.replaceChildren(
      ...[
        brand,
        n ? el('span', 'count', `${n} ausgewählt`) : null,
        n ? hint('Enter', 'Aufnehmen') : hint('Klick', 'Element'),
        hint('Ziehen', 'Elemente / Bereich'),
        hint('Shift', n ? 'Weitere' : 'Mehrere'),
        hint('Tab', 'Ebene'),
        el('span', 'sep'),
        padInfo,
        timer,
        el('span', 'sep'),
        hint('?', ''),
        hint('Esc', ''),
        S.help ? help : null,
      ].filter(Boolean),
    );
  }

  function describe(node) {
    if (!node || node.nodeType !== 1) return '';
    let s = node.tagName.toLowerCase();
    if (node.id) s += `#${node.id}`;
    const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).filter(Boolean) : [];
    if (cls.length) s += `.${cls.slice(0, 2).join('.')}${cls.length > 2 ? '…' : ''}`;
    return s.length > 60 ? `${s.slice(0, 59)}…` : s;
  }

  let rafPending = false;
  function scheduleUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      update();
    });
  }

  function place(node, left, top, width, height) {
    node.style.display = 'block';
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    if (width != null) {
      node.style.width = `${Math.max(0, width)}px`;
      node.style.height = `${Math.max(0, height)}px`;
    }
  }

  function itemClientRect(item) {
    if (item.node) return item.node.getBoundingClientRect();
    const { x, y, w, h } = item.doc;
    return { left: x - scrollX, top: y - scrollY, width: w, height: h };
  }

  /** Gemeinsames Rechteck (Client-Koordinaten) mehrerer Ziele. */
  function unionClientRect(items) {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (const it of items) {
      const rc = itemClientRect(it);
      if (rc.width <= 0 && rc.height <= 0) continue;
      l = Math.min(l, rc.left);
      t = Math.min(t, rc.top);
      r = Math.max(r, rc.left + rc.width);
      b = Math.max(b, rc.top + rc.height);
    }
    if (!Number.isFinite(l)) return { left: 0, top: 0, width: 0, height: 0 };
    return { left: l, top: t, width: r - l, height: b - t };
  }

  function renderSelection() {
    const boxes = ui.sels.children;
    while (boxes.length > S.selection.length) boxes[boxes.length - 1].remove();
    while (boxes.length < S.selection.length) {
      const b = el('div', 'sel');
      b.append(el('b'));
      ui.sels.append(b);
    }
    S.selection.forEach((item, i) => {
      const r = itemClientRect(item);
      place(boxes[i], r.left, r.top, r.width, r.height);
      boxes[i].firstChild.textContent = String(i + 1);
    });
  }

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'BR', 'WBR']);
  const REPLACED_TAGS = new Set([
    'IMG', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'HR',
  ]);

  function isTransparentColor(c) {
    if (!c || c === 'transparent') return true;
    const m = c.match(/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)$/);
    return m ? Number(m[1]) === 0 : false;
  }

  function hasVisualContent(node, cs) {
    if (REPLACED_TAGS.has(node.tagName)) return true;
    if (!isTransparentColor(cs.backgroundColor)) return true;
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
    if (cs.boxShadow && cs.boxShadow !== 'none') return true;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && !isTransparentColor(cs[`border${side}Color`])) return true;
    }
    for (const child of node.childNodes) {
      if (child.nodeType === 3 && child.nodeValue.trim()) return true;
    }
    return node.children.length > 0;
  }

  function hasZeroOpacity(node) {
    for (let cur = node; cur && cur !== document.documentElement; cur = cur.parentElement) {
      if (Number(getComputedStyle(cur).opacity) === 0) return true;
    }
    return false;
  }

  function containsDeep(ancestor, node) {
    let cur = node;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parentNode || cur.host;
    }
    return false;
  }

  function topElementAt(x, y) {
    const cx = Math.min(innerWidth - 1, Math.max(0, x));
    const cy = Math.min(innerHeight - 1, Math.max(0, y));
    for (const raw of document.elementsFromPoint(cx, cy)) {
      if (raw === ui?.host || raw === toastHost?.host) continue;
      let node = raw;
      while (node.shadowRoot) {
        const inner = node.shadowRoot.elementsFromPoint(cx, cy)[0];
        if (!inner || inner === node) break;
        node = inner;
      }
      return node;
    }
    return null;
  }

  function isForeground(node, er) {
    const l = Math.max(0, er.left);
    const t = Math.max(0, er.top);
    const r = Math.min(innerWidth, er.right);
    const b = Math.min(innerHeight, er.bottom);
    if (r - l < 1 || b - t < 1) return false;
    const w = r - l;
    const h = b - t;
    const pts =
      w >= 8 && h >= 8
        ? [
            [l + w * 0.5, t + h * 0.5],
            [l + w * 0.25, t + h * 0.25],
            [l + w * 0.75, t + h * 0.25],
            [l + w * 0.25, t + h * 0.75],
            [l + w * 0.75, t + h * 0.75],
          ]
        : [[l + w * 0.5, t + h * 0.5]];
    let hits = 0;
    for (const [px, py] of pts) {
      const top = topElementAt(px, py);
      if (top && containsDeep(node, top)) hits++;
    }
    return hits >= Math.ceil(pts.length / 2);
  }

  /**
   * Findet sichtbare Vordergrund-Elemente, die vollständig im aufgezogenen Rechteck liegen.
   * Ist ein Elternelement bereits vollständig enthalten, werden dessen Kinder nicht einzeln gelistet.
   */
  function findElementsInDrag(dr) {
    if (dr.width < 2 || dr.height < 2 || !document.body) return [];
    const tol = 2;
    const out = [];
    const MAX_HITS = 50;

    function walk(parent) {
      for (const node of parent.children) {
        if (out.length >= MAX_HITS) return;
        if (node === ui?.host || node === toastHost?.host || SKIP_TAGS.has(node.tagName)) continue;
        const er = node.getBoundingClientRect();
        const inside =
          er.width >= 2 &&
          er.height >= 2 &&
          er.left >= dr.left - tol &&
          er.top >= dr.top - tol &&
          er.right <= dr.right + tol &&
          er.bottom <= dr.bottom + tol;

        if (inside) {
          const cs = getComputedStyle(node);
          if (cs.display === 'none' || Number(cs.opacity) === 0) continue;
          if (cs.visibility !== 'hidden' && !hasZeroOpacity(node) && hasVisualContent(node, cs) && isForeground(node, er)) {
            out.push(node);
            continue;
          }
        }
        if (node.shadowRoot) walk(node.shadowRoot);
        if (node.children.length) walk(node);
      }
    }

    walk(document.body);
    return out;
  }

  function renderDragHits(matches) {
    const boxes = ui.dragHits.children;
    while (boxes.length > matches.length) boxes[boxes.length - 1].remove();
    while (boxes.length < matches.length) ui.dragHits.append(el('div', 'drag-hit'));
    matches.forEach((node, i) => {
      const r = node.getBoundingClientRect();
      place(boxes[i], r.left, r.top, r.width, r.height);
    });
  }

  function updateDrag() {
    const r = dragDocRect();
    const cl = { left: r.x - scrollX, top: r.y - scrollY, right: r.x - scrollX + r.w, bottom: r.y - scrollY + r.h, width: r.w, height: r.h };
    place(ui.drag, cl.left, cl.top, cl.width, cl.height);
    ui.pad.style.display = ui.box.style.display = 'none';

    const matches = S.drag.alt ? [] : findElementsInDrag(cl);
    S.drag.matches = matches;
    renderDragHits(matches);

    if (matches.length === 1) {
      const mr = matches[0].getBoundingClientRect();
      ui.label.replaceChildren(describe(matches[0]), el('span', 'dim', `${Math.round(mr.width)} × ${Math.round(mr.height)}`));
    } else if (matches.length > 1) {
      const u = unionClientRect(matches.map((node) => ({ node })));
      ui.label.replaceChildren(`${matches.length} Elemente`, el('span', 'dim', `${Math.round(u.width)} × ${Math.round(u.height)}`));
    } else {
      ui.label.replaceChildren('Bereich', el('span', 'dim', `${Math.round(r.w)} × ${Math.round(r.h)}`));
    }
    ui.label.style.display = 'block';
    const lw = ui.label.offsetWidth;
    let ly = cl.top - 30;
    if (ly < 4) ly = cl.top + cl.height + 6;
    const lx = Math.min(Math.max(4, cl.left), Math.max(4, innerWidth - lw - 4));
    place(ui.label, lx, Math.min(innerHeight - 30, ly));
  }

  function update() {
    if (!ui) return;
    renderSelection();
    if (S.drag?.active) return updateDrag();
    ui.drag.style.display = 'none';
    if (ui.dragHits.childElementCount) ui.dragHits.replaceChildren();
    const node = S.hover;
    if (!node || !node.isConnected) {
      ui.pad.style.display = ui.box.style.display = ui.label.style.display = 'none';
      return;
    }
    const r = node.getBoundingClientRect();
    const p = S.settings.padding;
    place(ui.box, r.left, r.top, r.width, r.height);
    const hasPad = p.top || p.right || p.bottom || p.left;
    if (hasPad) place(ui.pad, r.left - p.left, r.top - p.top, r.width + p.left + p.right, r.height + p.top + p.bottom);
    else ui.pad.style.display = 'none';

    const at = S.layers.indexOf(node);
    const layer = S.layers.length > 1 && at >= 0 ? ` · Ebene ${at + 1}/${S.layers.length}` : '';
    ui.label.replaceChildren(describe(node), el('span', 'dim', `${Math.round(r.width)} × ${Math.round(r.height)}${layer}`));
    ui.label.style.display = 'block';
    const lw = ui.label.offsetWidth;
    const top = r.top - (hasPad ? p.top : 0);
    let ly = top - 30;
    if (ly < 4) ly = Math.min(innerHeight - 30, r.bottom + (hasPad ? p.bottom : 0) + 6);
    if (ly > innerHeight - 30) ly = Math.max(4, r.top + 4);
    const lx = Math.min(Math.max(4, r.left - (hasPad ? p.left : 0)), Math.max(4, innerWidth - lw - 4));
    place(ui.label, lx, ly);

    ui.hud.classList.toggle('top', S.mouse.y > innerHeight - 110);
  }

  function setHover(node, { keepStack = false } = {}) {
    if (!node || node === ui?.host) return;
    if (!keepStack) S.downStack = [];
    S.hover = node;
    scheduleUpdate();
  }

  /**
   * Alle Elemente an einem Punkt, oberstes zuerst. Vorfahren bereits gelisteter Elemente fehlen
   * (die erreicht man mit ↑), so bleiben nur die wirklich übereinanderliegenden Ebenen übrig,
   * z. B. Menü → Blur-Hintergrund → Seiteninhalt.
   */
  function layersAt(x, y) {
    const out = [];
    for (const raw of document.elementsFromPoint(x, y)) {
      let node = raw;
      // In offene Shadow Roots hineinschauen
      while (node.shadowRoot) {
        const inner = node.shadowRoot.elementsFromPoint(x, y)[0];
        if (!inner || inner === node) break;
        node = inner;
      }
      if (node === ui?.host || out.some((k) => node.contains(k))) continue;
      out.push(node);
      if (out.length >= 30) break;
    }
    return out;
  }

  function elementAt(x, y) {
    return layersAt(x, y)[0] ?? null;
  }

  // Fadenkreuz über die ganze Seite, ohne das DOM der Seite zu verändern und unabhängig von deren CSP.
  let cursorSheet = null;
  function setCursor(on) {
    try {
      if (on) {
        if (!cursorSheet) {
          cursorSheet = new CSSStyleSheet();
          cursorSheet.replaceSync('*, *::before, *::after { cursor: crosshair !important; }');
        }
        if (!document.adoptedStyleSheets.includes(cursorSheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, cursorSheet];
      } else if (cursorSheet) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== cursorSheet);
      }
    } catch {
      /* Cursor ist nur Komfort */
    }
  }

  // -------------------------------------------------------------------------
  // Ereignisse im Auswahlmodus
  // -------------------------------------------------------------------------

  const BLOCKED = ['dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend'];
  // Pointer-Ereignisse nur abschirmen, nicht abbrechen: ein abgebrochenes pointerdown würde
  // mousemove/mouseup während des Ziehens unterdrücken. Bewegungen (mouse/pointer move, over, enter)
  // bleiben bewusst unberührt, damit Hover-Menüs der Seite offen bleiben.
  const SHIELDED = ['pointerdown', 'pointerup'];
  const shield = (e) => e.stopImmediatePropagation();
  const DRAG_THRESHOLD = 5;

  function block(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** Aufgezogener Bereich in Dokument-Koordinaten (Start bis aktuelle Mausposition). */
  function dragDocRect() {
    const d = S.drag;
    const x1 = S.mouse.x + scrollX;
    const y1 = S.mouse.y + scrollY;
    return { x: Math.min(d.x, x1), y: Math.min(d.y, y1), w: Math.abs(x1 - d.x), h: Math.abs(y1 - d.y) };
  }

  function onDown(e) {
    block(e);
    if (e.button !== 0) return;
    S.mouse = { x: e.clientX, y: e.clientY };
    S.drag = { x: e.clientX + scrollX, y: e.clientY + scrollY, sx: e.clientX, sy: e.clientY, active: false, alt: e.altKey, matches: [] };
  }

  /**
   * Nach dem Aufziehen schickt der Browser noch ein Klick-Ereignis an die Seite. Wir entfernen unsere
   * Abfänger aber sofort, deshalb dieses eine Ereignis gesondert schlucken (sonst würde z. B. ein
   * Menü schließen oder ein Link navigieren).
   */
  function swallowNextClick() {
    let timer = 0;
    const handler = (ev) => {
      clearTimeout(timer);
      block(ev);
    };
    window.addEventListener('click', handler, { capture: true, once: true });
    timer = setTimeout(() => window.removeEventListener('click', handler, true), 400);
  }

  function mergeItems(base, incoming) {
    const out = [...base];
    for (const item of incoming) {
      if (item.node && out.some((it) => it.node === item.node)) continue;
      out.push(item);
    }
    return out;
  }

  function onUp(e) {
    block(e);
    if (!S.drag) return;
    S.mouse = { x: e.clientX, y: e.clientY };
    const wasDrag = S.drag.active;
    const r = dragDocRect();
    const forceArea = e.altKey || S.drag.alt;
    S.drag = null;
    if (!wasDrag) return; // normaler Klick → onClick
    S.suppressClick = true;
    swallowNextClick();
    scheduleUpdate();
    if (r.w < 2 || r.h < 2) return;
    const cl = { left: r.x - scrollX, top: r.y - scrollY, right: r.x - scrollX + r.w, bottom: r.y - scrollY + r.h, width: r.w, height: r.h };
    const matches = forceArea ? [] : findElementsInDrag(cl);
    const items = matches.length ? matches.map((node) => ({ node })) : [{ doc: r }];
    if (e.shiftKey) {
      S.selection = mergeItems(S.selection, items);
      renderHud();
      scheduleUpdate();
    } else {
      choose(mergeItems(S.selection, items));
    }
  }

  function onMove(e) {
    S.mouse = { x: e.clientX, y: e.clientY };
    if (S.drag) {
      S.drag.alt = e.altKey;
      if (!S.drag.active && Math.hypot(e.clientX - S.drag.sx, e.clientY - S.drag.sy) > DRAG_THRESHOLD) S.drag.active = true;
      if (S.drag.active) return scheduleUpdate();
    }
    S.layers = layersAt(e.clientX, e.clientY);
    const node = S.layers[0];
    if (node && node !== S.pointerEl) {
      S.pointerEl = node;
      setHover(node);
    } else {
      scheduleUpdate();
    }
  }

  function onClick(e) {
    block(e);
    if (S.suppressClick) {
      S.suppressClick = false;
      return;
    }
    if (e.button !== 0) return;
    const node = S.hover || elementAt(e.clientX, e.clientY);
    if (!node) return;
    if (e.shiftKey) toggleInSelection(node);
    else choose(S.selection.some((it) => it.node === node) ? S.selection : [...S.selection, { node }]);
  }

  function toggleInSelection(node) {
    const i = S.selection.findIndex((it) => it.node === node);
    if (i >= 0) S.selection.splice(i, 1);
    else S.selection.push({ node });
    renderHud();
    scheduleUpdate();
  }

  const DELAYS = [0, 3, 5, 10];
  async function cycleDelay() {
    const i = DELAYS.indexOf(S.settings.delay);
    S.settings.delay = DELAYS[(i + 1) % DELAYS.length];
    renderHud();
    try {
      const stored = (await chrome.storage.local.get('settings')).settings || {};
      await chrome.storage.local.set({ settings: { ...stored, delay: S.settings.delay } });
    } catch {
      /* Erweiterung wurde evtl. neu geladen */
    }
  }

  async function changePadding(delta) {
    const p = S.settings.padding;
    for (const k of ['top', 'right', 'bottom', 'left']) p[k] = Math.max(0, Math.min(512, (p[k] || 0) + delta));
    renderHud();
    scheduleUpdate();
    try {
      const stored = (await chrome.storage.local.get('settings')).settings || {};
      await chrome.storage.local.set({ settings: { ...stored, padding: { ...p } } });
    } catch {
      /* Erweiterung wurde evtl. neu geladen */
    }
  }

  function onKey(e) {
    if (!S.active) return;
    const k = e.key;
    let handled = true;
    switch (k) {
      case 'Escape':
        if (S.drag?.active) {
          S.drag = null;
          S.suppressClick = true;
          scheduleUpdate();
        } else cancel();
        break;
      case 'Enter':
      case ' ':
        if (S.selection.length) choose(S.selection);
        else if (S.hover) choose([{ node: S.hover }]);
        break;
      case 'Backspace':
      case 'Delete':
        S.selection.pop();
        renderHud();
        scheduleUpdate();
        break;
      case 'Tab': {
        // Tab → eine Ebene dahinter, Shift+Tab → davor
        if (S.mouse.x < 0) break;
        S.layers = layersAt(S.mouse.x, S.mouse.y);
        if (S.layers.length < 2) break;
        let i = S.layers.indexOf(S.hover);
        if (i < 0) i = S.layers.findIndex((l) => S.hover && (l.contains(S.hover) || S.hover.contains(l)));
        if (i < 0) i = 0;
        const next = Math.min(S.layers.length - 1, Math.max(0, i + (e.shiftKey ? -1 : 1)));
        setHover(S.layers[next]);
        break;
      }
      case '?':
        S.help = !S.help;
        renderHud();
        break;
      case 't':
      case 'T':
        cycleDelay();
        break;
      case 'ArrowUp': {
        const parent = S.hover?.parentElement;
        if (parent) {
          S.downStack.push(S.hover);
          setHover(parent, { keepStack: true });
        }
        break;
      }
      case 'ArrowDown': {
        const next = S.downStack.pop() || S.hover?.firstElementChild;
        if (next) setHover(next, { keepStack: true });
        break;
      }
      case 'ArrowLeft': {
        const prev = S.hover?.previousElementSibling;
        if (prev) setHover(prev);
        break;
      }
      case 'ArrowRight': {
        const next = S.hover?.nextElementSibling;
        if (next) setHover(next);
        break;
      }
      case '+':
      case '=':
        changePadding(4);
        break;
      case '-':
      case '_':
        changePadding(-4);
        break;
      case 'h':
      case 'H':
        if (S.hover && S.hover !== document.body && S.hover !== document.documentElement) {
          const node = S.hover;
          S.userHidden.push({ node, value: node.style.getPropertyValue('visibility'), prio: node.style.getPropertyPriority('visibility') });
          node.style.setProperty('visibility', 'hidden', 'important');
          S.pointerEl = null;
          S.hover = node.parentElement;
          scheduleUpdate();
        }
        break;
      case 'u':
      case 'U': {
        const last = S.userHidden.pop();
        if (last) restoreStyle(last.node, 'visibility', last.value, last.prio);
        scheduleUpdate();
        break;
      }
      case 'Alt':
        if (S.drag?.active) {
          S.drag.alt = true;
          scheduleUpdate();
        }
        handled = false;
        break;
      default:
        handled = false;
    }
    if (handled) block(e);
    // Andere Tasten nicht an die Seite weitergeben, Browser-Kürzel aber zulassen.
    else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopImmediatePropagation();
  }

  function blockKeyUp(e) {
    if (!S.active) return;
    if (e.key === 'Alt' && S.drag?.active) {
      S.drag.alt = false;
      scheduleUpdate();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
    e.stopImmediatePropagation();
  }

  function addListeners() {
    const opts = { capture: true, passive: false };
    window.addEventListener('mousemove', onMove, opts);
    window.addEventListener('mousedown', onDown, opts);
    window.addEventListener('mouseup', onUp, opts);
    window.addEventListener('click', onClick, opts);
    window.addEventListener('keydown', onKey, opts);
    window.addEventListener('keyup', blockKeyUp, opts);
    window.addEventListener('keypress', blockKeyUp, opts);
    for (const t of BLOCKED) window.addEventListener(t, block, opts);
    for (const t of SHIELDED) window.addEventListener(t, shield, opts);
    window.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
  }

  function removeListeners() {
    const opts = { capture: true };
    window.removeEventListener('mousemove', onMove, opts);
    window.removeEventListener('mousedown', onDown, opts);
    window.removeEventListener('mouseup', onUp, opts);
    window.removeEventListener('click', onClick, opts);
    window.removeEventListener('keydown', onKey, opts);
    window.removeEventListener('keyup', blockKeyUp, opts);
    window.removeEventListener('keypress', blockKeyUp, opts);
    for (const t of BLOCKED) window.removeEventListener(t, block, opts);
    for (const t of SHIELDED) window.removeEventListener(t, shield, opts);
    window.removeEventListener('scroll', scheduleUpdate, { capture: true });
    window.removeEventListener('resize', scheduleUpdate);
  }

  function start(settings) {
    S.settings = settings;
    if (S.active) {
      renderHud();
      scheduleUpdate();
      return;
    }
    S.active = true;
    S.selection = [];
    S.drag = null;
    S.suppressClick = false;
    S.pointerEl = null;
    S.downStack = [];
    mountUI();
    addListeners();
    setCursor(true);
    if (S.mouse.x >= 0) setHover(elementAt(S.mouse.x, S.mouse.y));
  }

  function stop() {
    S.active = false;
    removeListeners();
    setCursor(false);
    unmountUI();
  }

  function cancel() {
    stop();
    end();
  }

  async function choose(items) {
    if (!items?.length || !S.active) return;
    S.selection = items;
    stop();
    await frames(2); // Overlay sicher entfernt, bevor aufgenommen wird
    if (!(await countdown(S.settings.delay))) return end();
    try {
      await chrome.runtime.sendMessage({ type: 'webshot:selected', count: items.length });
    } catch (e) {
      showToast('WebShot wurde aktualisiert – bitte die Seite neu laden.', 'error');
    }
  }

  /**
   * Zählt sichtbar herunter, damit z. B. ein Menü per Hover geöffnet werden kann. Esc bricht ab.
   * Die Anzeige verschwindet vor der Aufnahme. Ergebnis: false bei Abbruch.
   */
  function countdown(seconds) {
    if (!seconds) return Promise.resolve(true);
    return new Promise((resolve) => {
      const { host, root } = createHost('webshot-countdown');
      const dial = el('span', 'dial');
      const ring = document.createElementNS(SVG_NS, 'svg');
      ring.setAttribute('viewBox', '0 0 38 38');
      for (const cls of ['track', 'prog']) {
        const c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('class', cls);
        c.setAttribute('cx', '19');
        c.setAttribute('cy', '19');
        c.setAttribute('r', '15');
        ring.append(c);
      }
      const n = el('span', 'n', String(seconds));
      dial.append(ring, n);
      const text = el('span', null, 'Aufnahme gleich');
      text.append(el('small', null, 'Seite bedienen, z. B. Menü öffnen · Esc bricht ab'));
      const pill = el('div', 'countdown');
      pill.style.setProperty('--t', `${seconds}s`);
      pill.append(dial, text);
      root.append(pill);
      let left = seconds;
      let timer = 0;
      const finish = async (ok) => {
        clearInterval(timer);
        window.removeEventListener('keydown', onEsc, true);
        host.remove();
        await frames(2);
        resolve(ok);
      };
      const onEsc = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(false);
      };
      window.addEventListener('keydown', onEsc, true);
      timer = setInterval(() => {
        left -= 1;
        if (left <= 0) finish(true);
        else n.textContent = String(left);
      }, 1000);
    });
  }

  // -------------------------------------------------------------------------
  // Aufnahme-Unterstützung (vom Service Worker gesteuert)
  // -------------------------------------------------------------------------

  function restoreStyle(node, prop, value, prio) {
    if (value) node.style.setProperty(prop, value, prio);
    else node.style.removeProperty(prop);
  }

  function overrideStyle(node, prop, value) {
    S.savedStyles.push({ node, prop, value: node.style.getPropertyValue(prop), prio: node.style.getPropertyPriority(prop) });
    node.style.setProperty(prop, value, 'important');
  }

  function hideFixedElements(targets) {
    const all = document.body ? document.body.getElementsByTagName('*') : [];
    for (const node of all) {
      if (node === ui?.host || targets.some((t) => node.contains(t) || t.contains(node))) continue;
      const pos = getComputedStyle(node).position;
      if (pos === 'fixed' || pos === 'sticky') {
        S.autoHidden.push({ node, value: node.style.getPropertyValue('visibility'), prio: node.style.getPropertyPriority('visibility') });
        node.style.setProperty('visibility', 'hidden', 'important');
      }
    }
  }

  function restoreAutoHidden() {
    for (const s of S.autoHidden.splice(0).reverse()) restoreStyle(s.node, 'visibility', s.value, s.prio);
  }

  function labelFor(items) {
    if (items.length > 1) return `${items.length}-ziele`;
    return items[0].node ? describe(items[0].node) : 'bereich';
  }

  /** index = null → alle gewählten Ziele als ein Bild, sonst nur das Ziel mit diesem Index. */
  function prepare({ margin, hideFixed = 'auto', index = null }) {
    const items = index == null ? S.selection : [S.selection[index]].filter(Boolean);
    if (!items.length || items.some((it) => it.node && !it.node.isConnected)) {
      return { ok: false, error: 'Das gewählte Element existiert nicht mehr.' };
    }
    S.captureItems = items;
    unmountUI();
    // Bei Serien (ein Bild pro Ziel) nur beim ersten Ziel vorbereiten
    if (!S.savedScroll) {
      S.savedScroll = { x: scrollX, y: scrollY };
      overrideStyle(document.documentElement, 'scroll-behavior', 'auto');
      if (document.body) overrideStyle(document.body, 'scroll-behavior', 'auto');
    }

    const r = unionClientRect(items);
    if (r.width < 1 || r.height < 1) return { ok: false, error: 'Das Element hat keine sichtbare Größe.' };

    const de = document.documentElement;
    const se = document.scrollingElement || de;
    const docW = Math.max(de.scrollWidth, document.body?.scrollWidth || 0, se.clientWidth);
    const docH = Math.max(de.scrollHeight, document.body?.scrollHeight || 0, se.clientHeight);

    const ex = r.left + scrollX;
    const ey = r.top + scrollY;
    const x0 = Math.min(ex, Math.max(0, ex - margin.left));
    const y0 = Math.min(ey, Math.max(0, ey - margin.top));
    const x1 = Math.max(ex + r.width, Math.min(docW, ex + r.width + margin.right));
    const y1 = Math.max(ey + r.height, Math.min(docH, ey + r.height + margin.bottom));

    S.elementLocal = { x: ex - x0, y: ey - y0, w: r.width, h: r.height };

    // Fixierte/klebende Elemente erscheinen sonst in jeder Kachel. Nur dann ausblenden, wenn der Bereich
    // über das Fenster hinausreicht – ansonsten bleibt alles so, wie es auf dem Bildschirm zu sehen ist
    // (offene Menüs, Dialoge, Blur-Flächen).
    const needsStitching = x1 - x0 > se.clientWidth + 0.5 || y1 - y0 > se.clientHeight + 0.5;
    restoreAutoHidden();
    if (hideFixed === 'all' || (hideFixed === 'auto' && needsStitching)) {
      hideFixedElements(S.selection.filter((it) => it.node).map((it) => it.node));
    }
    return {
      ok: true,
      metrics: {
        region: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
        element: S.elementLocal,
        viewport: { vw: se.clientWidth, vh: se.clientHeight, innerWidth },
        dpr: devicePixelRatio,
        label: labelFor(items),
      },
    };
  }

  async function scrollAndMeasure({ x, y }) {
    if (!S.captureItems.length || S.captureItems.some((it) => it.node && !it.node.isConnected)) {
      return { ok: false, error: 'Das gewählte Element existiert nicht mehr.' };
    }
    if (x != null && y != null) window.scrollTo({ left: Math.max(0, x), top: Math.max(0, y), behavior: 'instant' });
    await frames(2);
    await sleep(40);
    const r = unionClientRect(S.captureItems);
    return { ok: true, pos: { cx: r.left - S.elementLocal.x, cy: r.top - S.elementLocal.y } };
  }

  function restore() {
    for (const s of S.autoHidden.splice(0).reverse()) restoreStyle(s.node, 'visibility', s.value, s.prio);
    if (S.savedScroll) window.scrollTo({ left: S.savedScroll.x, top: S.savedScroll.y, behavior: 'instant' });
    S.savedScroll = null;
    for (const s of S.savedStyles.splice(0).reverse()) restoreStyle(s.node, s.prop, s.value, s.prio);
  }

  function end() {
    restore();
    for (const s of S.userHidden.splice(0)) restoreStyle(s.node, 'visibility', s.value, s.prio);
    S.selection = [];
    S.captureItems = [];
  }

  async function copy(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/png' });
    try {
      window.focus();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  }

  let toastHost = null;
  let toastTimer = 0;
  function dismissToast() {
    clearTimeout(toastTimer);
    toastTimer = 0;
    toastHost?.host.remove();
    toastHost = null;
  }

  function showToast(text, kind = 'info', note = '', action = null) {
    dismissToast();
    toastHost = createHost('webshot-toast');
    const box = el('div', `toast ${kind}`);
    const ic = el('span', 'ic');
    ic.append(svgIcon(kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'info'));
    const body = el('span', 'body');
    body.append(el('span', 'msg', text));
    if (note) body.append(el('span', 'note', note));
    if (action?.id) {
      const btn = el('button', 'toast-btn', 'Im Editor öffnen');
      btn.type = 'button';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissToast();
        chrome.runtime.sendMessage({ type: 'webshot:open-editor', id: action.id, note: action.note || '' }).catch(() => {});
      });
      body.append(btn);
    }
    const close = el('button', 'toast-close');
    close.type = 'button';
    close.title = 'Schließen';
    close.setAttribute('aria-label', 'Schließen');
    close.append(svgIcon('close'));
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissToast();
    });
    box.append(ic, body, close);
    toastHost.root.append(box);

    const duration = action?.id || note || kind === 'error' ? 6000 : 3500;
    const arm = (ms) => {
      clearTimeout(toastTimer);
      toastTimer = setTimeout(dismissToast, ms);
    };
    box.addEventListener('mouseenter', () => clearTimeout(toastTimer));
    box.addEventListener('mouseleave', () => arm(2500));
    arm(duration);
  }

  // -------------------------------------------------------------------------
  // Nachrichten
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg?.type) {
      case 'webshot:pick':
        start(msg.settings);
        sendResponse({ ok: true });
        return false;
      case 'webshot:select': {
        try {
          const node = document.querySelector(msg.selector);
          if (!node) {
            sendResponse({ ok: false, error: `Kein Element passt auf „${msg.selector}“.` });
          } else {
            if (S.active) stop();
            S.selection = [{ node }];
            sendResponse({ ok: true });
          }
        } catch {
          sendResponse({ ok: false, error: `Ungültiger CSS-Selektor: „${msg.selector}“` });
        }
        return false;
      }
      case 'webshot:countdown':
        countdown(msg.seconds).then((ok) => {
          if (!ok) end();
          sendResponse({ ok });
        });
        return true;
      case 'webshot:prepare':
        sendResponse(prepare(msg));
        return false;
      case 'webshot:scroll':
        scrollAndMeasure(msg).then(sendResponse);
        return true;
      case 'webshot:restore':
        restore();
        sendResponse({ ok: true });
        return false;
      case 'webshot:end':
        end();
        sendResponse({ ok: true });
        return false;
      case 'webshot:copy':
        copy(msg.base64).then(sendResponse);
        return true;
      case 'webshot:toast':
        showToast(msg.text, msg.kind, msg.note, msg.action);
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  });
})();
