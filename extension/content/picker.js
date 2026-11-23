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
    .pad, .box, .label { position: fixed; pointer-events: none; display: none; }
    .pad { border: 1px dashed rgba(14,165,233,.95); background: rgba(14,165,233,.10); border-radius: 2px; }
    .box { outline: 2px solid #0ea5e9; outline-offset: -1px; background: rgba(14,165,233,.18); }
    .label { font: 500 12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #f8fafc;
      background: #0f172a; padding: 6px 8px; border-radius: 6px; white-space: nowrap;
      box-shadow: 0 4px 14px rgba(0,0,0,.25); max-width: calc(100vw - 16px); overflow: hidden; text-overflow: ellipsis; }
    .label .dim { color: #7dd3fc; margin-left: 6px; }
    .hud { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); pointer-events: none;
      display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px; align-items: center; max-width: calc(100vw - 32px);
      font: 12px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #cbd5e1;
      background: rgba(15,23,42,.94); padding: 9px 14px; border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.08); }
    .hud.top { top: 16px; bottom: auto; }
    .hud .count { color: #0f172a; background: #fbbf24; border-radius: 999px; padding: 1px 8px; font-weight: 650; }
    .sel { position: fixed; pointer-events: none; outline: 2px solid #f59e0b; outline-offset: -1px; background: rgba(245,158,11,.16); }
    .sel b { position: absolute; left: -1px; top: -1px; transform: translateY(-100%); background: #f59e0b; color: #0f172a;
      font: 700 11px/1 ui-sans-serif, system-ui, sans-serif; padding: 3px 6px; border-radius: 4px 4px 0 0; }
    .drag { position: fixed; pointer-events: none; display: none; border: 1.5px solid #0ea5e9; background: rgba(14,165,233,.14);
      box-shadow: 0 0 0 100vmax rgba(15,23,42,.28); }
    .countdown { position: fixed; top: 16px; right: 16px; pointer-events: none; display: flex; align-items: center; gap: 10px;
      font: 13px/1.3 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #e2e8f0;
      background: rgba(15,23,42,.94); padding: 8px 14px 8px 8px; border-radius: 999px; box-shadow: 0 10px 30px rgba(0,0,0,.3); }
    .countdown .n { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: #0ea5e9;
      color: #fff; font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; }
    .countdown small { display: block; color: #94a3b8; font-size: 11px; }
    .hud .brand { font-weight: 650; color: #7dd3fc; }
    .hud .val { color: #fff; font-variant-numeric: tabular-nums; }
    kbd { font: 11px/1 ui-monospace, "Cascadia Mono", Consolas, monospace; color: #fff; background: rgba(255,255,255,.12);
      border: 1px solid rgba(255,255,255,.2); border-bottom-width: 2px; border-radius: 4px; padding: 2px 5px; margin-right: 3px; }
    .toast { position: fixed; right: 16px; bottom: 16px; max-width: min(420px, calc(100vw - 32px)); pointer-events: none;
      font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #f8fafc;
      background: #0f172a; padding: 11px 14px 11px 12px; border-radius: 10px; display: flex; gap: 10px; align-items: flex-start;
      box-shadow: 0 10px 30px rgba(0,0,0,.3); border-left: 4px solid #0ea5e9;
      animation: in .18s ease-out; }
    .toast.success { border-left-color: #22c55e; }
    .toast.error { border-left-color: #ef4444; }
    .toast .note { display: block; color: #94a3b8; font-size: 12px; margin-top: 2px; }
    @keyframes in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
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
    root.append(sels, pad, box, drag, label, hud);
    ui = { host, root, sels, pad, box, drag, label, hud };
    renderHud();
  }

  function unmountUI() {
    ui?.host.remove();
    ui = null;
  }

  function hint(key, text) {
    const s = el('span');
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
    const padInfo = hint('+ −', 'Abstand ');
    padInfo.append(el('span', 'val', paddingText()));
    const timer = hint('T', 'Timer ');
    timer.append(el('span', 'val', S.settings.delay ? `${S.settings.delay} s` : 'aus'));
    const n = S.selection.length;
    ui.hud.replaceChildren(
      ...[
        el('span', 'brand', 'WebShot'),
        n ? el('span', 'count', `${n} ausgewählt`) : null,
        n ? hint('Enter', 'aufnehmen') : hint('Klick', 'Element'),
        hint('Ziehen', 'Bereich'),
        hint('Shift', n ? 'weitere' : 'mehrere'),
        hint('↑ ↓', 'Eltern/Kind'),
        hint('← →', 'Nachbarn'),
        hint('Tab', 'Ebene'),
        padInfo,
        timer,
        hint('H', 'ausblenden'),
        hint('Esc', 'abbrechen'),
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

  function updateDrag() {
    const r = dragDocRect();
    place(ui.drag, r.x - scrollX, r.y - scrollY, r.w, r.h);
    ui.pad.style.display = ui.box.style.display = 'none';
    ui.label.replaceChildren('Bereich', el('span', 'dim', `${Math.round(r.w)} × ${Math.round(r.h)}`));
    ui.label.style.display = 'block';
    let ly = r.y - scrollY - 30;
    if (ly < 4) ly = r.y - scrollY + r.h + 6;
    place(ui.label, Math.max(4, r.x - scrollX), Math.min(innerHeight - 30, ly));
  }

  function update() {
    if (!ui) return;
    renderSelection();
    if (S.drag?.active) return updateDrag();
    ui.drag.style.display = 'none';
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
    S.drag = { x: e.clientX + scrollX, y: e.clientY + scrollY, sx: e.clientX, sy: e.clientY, active: false };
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

  function onUp(e) {
    block(e);
    if (!S.drag) return;
    S.mouse = { x: e.clientX, y: e.clientY };
    const wasDrag = S.drag.active;
    const r = dragDocRect();
    S.drag = null;
    if (!wasDrag) return; // normaler Klick → onClick
    S.suppressClick = true;
    swallowNextClick();
    scheduleUpdate();
    if (r.w < 2 || r.h < 2) return;
    const item = { doc: r };
    if (e.shiftKey) addToSelection(item);
    else choose([...S.selection, item]);
  }

  function onMove(e) {
    S.mouse = { x: e.clientX, y: e.clientY };
    if (S.drag) {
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

  function addToSelection(item) {
    S.selection.push(item);
    renderHud();
    scheduleUpdate();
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
      default:
        handled = false;
    }
    if (handled) block(e);
    // Andere Tasten nicht an die Seite weitergeben, Browser-Kürzel aber zulassen.
    else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopImmediatePropagation();
  }

  function blockKeyUp(e) {
    if (!S.active || e.ctrlKey || e.metaKey || e.altKey) return;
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
      const n = el('span', 'n', String(seconds));
      const text = el('span', null, 'Aufnahme gleich');
      text.append(el('small', null, 'Seite bedienen, z. B. Menü öffnen · Esc bricht ab'));
      const pill = el('div', 'countdown');
      pill.append(n, text);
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
  function showToast(text, kind = 'info', note = '') {
    toastHost?.host.remove();
    clearTimeout(toastTimer);
    toastHost = createHost('webshot-toast');
    const box = el('div', `toast ${kind}`);
    const body = el('span', null, text);
    if (note) body.append(el('span', 'note', note));
    box.append(body);
    toastHost.root.append(box);
    toastTimer = setTimeout(() => {
      toastHost?.host.remove();
      toastHost = null;
    }, note ? 6000 : 3500);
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
        showToast(msg.text, msg.kind, msg.note);
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  });
})();
