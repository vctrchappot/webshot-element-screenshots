// Einstellungs-Oberfläche, geteilt von Popup und Editor.
// Vier Tabs (Abstand · Stil · Export · Aufnahme); „Aufnahme“ gibt es nur im Popup.

import { GRADIENTS } from './settings.js';
import { icon } from './icons.js';

const SIDES = ['top', 'right', 'bottom', 'left'];
const SIDE_LABEL = { top: 'Oben', right: 'Rechts', bottom: 'Unten', left: 'Links' };

function get(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

function set(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = value;
}

function h(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) n.append(c);
  return n;
}

const storage = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* nur Komfort */
    }
  },
};

/**
 * @param {HTMLElement} root
 * @param {object} settings  wird direkt verändert
 * @param {{context: 'popup'|'editor', onChange: (s: object, path: string) => void}} options
 */
export function mountControls(root, settings, { context = 'popup', onChange = () => {} } = {}) {
  const syncers = [];
  const conditions = [];
  let current = settings;

  const refresh = () => {
    for (const s of syncers) s(current);
    for (const [node, pred] of conditions) node.hidden = !pred(current);
  };
  const changed = (path) => {
    refresh();
    onChange(current, path);
  };
  const when = (pred, node) => {
    conditions.push([node, pred]);
    return node;
  };

  // --- Bausteine -----------------------------------------------------------------

  const group = (title, ...children) =>
    h('section', { class: 'ws-group' }, title ? h('h3', { class: 'ws-group-title', text: title }) : null, ...children);

  const row = (label, ...controls) =>
    h('div', { class: 'ws-row' }, h('span', { class: 'ws-label', text: label }), h('div', { class: 'ws-control' }, ...controls));

  const range = (path, { min = 0, max = 100, step = 1, unit = 'px', toView = (v) => v, fromView = (v) => v, after } = {}) => {
    const input = h('input', { type: 'range', min, max, step, class: 'ws-range', 'aria-label': path });
    const num = h('input', { type: 'number', min, step, class: 'ws-num', 'aria-label': path });
    const apply = (raw) => {
      const v = Number(raw);
      if (!Number.isFinite(v)) return;
      set(current, path, fromView(Math.max(min, v)));
      after?.();
      changed(path);
    };
    input.addEventListener('input', () => apply(input.value));
    num.addEventListener('input', () => num.value !== '' && apply(num.value));
    syncers.push((s) => {
      const v = toView(get(s, path));
      input.value = String(v);
      input.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`);
      if (document.activeElement !== num) num.value = String(Math.round(v * 100) / 100);
    });
    return h('div', { class: 'ws-range-wrap' }, input, h('label', { class: 'ws-num-wrap' }, num, h('span', { class: 'ws-unit', text: unit })));
  };

  const color = (path, label, { showHex = true } = {}) => {
    const input = h('input', { type: 'color', class: 'ws-color', 'aria-label': label || path, title: label || 'Farbe wählen' });
    const hex = h('span', { class: 'ws-hex' });
    input.addEventListener('input', () => {
      set(current, path, input.value);
      changed(path);
    });
    syncers.push((s) => {
      input.value = get(s, path);
      hex.textContent = String(get(s, path)).replace('#', '');
    });
    return h('span', { class: 'ws-color-field' }, input, showHex ? hex : null);
  };

  const toggle = (label, { getValue, setValue, hint }) => {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', async () => {
      const ok = await setValue(input.checked);
      if (ok === false) input.checked = !input.checked;
      else changed(label);
    });
    syncers.push((s) => (input.checked = !!getValue(s)));
    return h(
      'label',
      { class: 'ws-toggle' },
      h('span', { class: 'ws-toggle-text' }, h('span', { text: label }), hint ? h('small', { text: hint }) : null),
      input,
      h('span', { class: 'ws-switch', 'aria-hidden': 'true' }),
    );
  };
  const boolToggle = (path, label, hint) =>
    toggle(label, { getValue: (s) => get(s, path), setValue: (v) => set(current, path, v), hint });

  const segmented = (path, options) => {
    const wrap = h('div', { class: 'ws-seg', role: 'radiogroup' });
    const buttons = options.map(([value, label, title]) => {
      const b = h('button', { type: 'button', role: 'radio', class: 'ws-seg-btn', text: label, title });
      b.addEventListener('click', () => {
        set(current, path, value);
        changed(path);
      });
      wrap.append(b);
      return [value, b];
    });
    syncers.push((s) => {
      const v = String(get(s, path));
      for (const [value, b] of buttons) {
        const on = String(value) === v;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
      }
    });
    return wrap;
  };

  const text = (path, placeholder) => {
    const input = h('input', { type: 'text', class: 'ws-text', placeholder, spellcheck: 'false' });
    input.addEventListener('input', () => {
      set(current, path, input.value);
      changed(path);
    });
    syncers.push((s) => document.activeElement !== input && (input.value = get(s, path)));
    return input;
  };

  // --- Tab „Abstand“ --------------------------------------------------------------

  const setAllPadding = (v) => {
    for (const k of SIDES) current.padding[k] = v;
  };

  // Box-Modell: gestrichelt = Abstand, weiß = Element. Die Ränder wachsen mit den Werten mit.
  const box = h('div', { class: 'ws-bm-box' });
  const el = h('div', { class: 'ws-bm-el' });
  const linkBtn = h('button', { type: 'button', class: 'icon-btn ws-bm-link', title: 'Alle Seiten verknüpfen' });
  linkBtn.addEventListener('click', () => {
    current.paddingLinked = !current.paddingLinked;
    if (current.paddingLinked) setAllPadding(current.padding.top);
    changed('paddingLinked');
  });
  el.append(linkBtn);
  box.append(el);

  const sideInputs = Object.fromEntries(
    SIDES.map((k) => {
      const input = h('input', { type: 'number', min: 0, step: 1, class: `ws-bm-in ws-bm-${k}`, 'aria-label': `Abstand ${SIDE_LABEL[k]}`, title: SIDE_LABEL[k] });
      input.addEventListener('input', () => {
        const v = Number(input.value);
        if (input.value === '' || !Number.isFinite(v)) return;
        if (current.paddingLinked) setAllPadding(Math.max(0, v));
        else current.padding[k] = Math.max(0, v);
        changed('padding');
      });
      return [k, input];
    }),
  );
  syncers.push((s) => {
    for (const k of SIDES) if (document.activeElement !== sideInputs[k]) sideInputs[k].value = String(s.padding[k]);
    const scale = (v) => Math.round(Math.min(24, 3 + v * 0.35));
    box.style.padding = `${scale(s.padding.top)}px ${scale(s.padding.right)}px ${scale(s.padding.bottom)}px ${scale(s.padding.left)}px`;
    linkBtn.replaceChildren(icon(s.paddingLinked ? 'link' : 'unlink', 14));
    linkBtn.classList.toggle('active', s.paddingLinked);
    linkBtn.setAttribute('aria-pressed', String(s.paddingLinked));
    linkBtn.title = s.paddingLinked ? 'Seiten sind verknüpft – klicken zum Lösen' : 'Seiten einzeln – klicken zum Verknüpfen';
  });
  const boxModel = h('div', { class: 'ws-bm' }, sideInputs.top, sideInputs.left, box, sideInputs.right, sideInputs.bottom);

  const allSides = range('padding.top', { min: 0, max: 200, after: () => setAllPadding(current.padding.top) });

  const presets = h(
    'div',
    { class: 'ws-chips' },
    [0, 8, 16, 24, 32, 48, 64].map((v) => {
      const b = h('button', { type: 'button', class: 'ws-chip', text: String(v) });
      b.addEventListener('click', () => {
        setAllPadding(v);
        changed('padding');
      });
      syncers.push((s) => {
        const p = s.padding;
        b.classList.toggle('active', p.top === v && p.right === v && p.bottom === v && p.left === v);
      });
      return b;
    }),
  );

  const fillHint = h('span', { class: 'ws-muted' });
  syncers.push((s) => {
    fillHint.textContent = s.fill === 'page' ? 'am Seitenrand' : 'Farbe des Abstands';
  });

  const panelPadding = [
    group(null, boxModel, row('Alle Seiten', allSides), presets),
    group(
      'Füllung',
      segmented('fill', [
        ['page', 'Seite', 'Echten Seiteninhalt rund um das Element aufnehmen'],
        ['color', 'Farbe', 'Abstand mit einer Farbe füllen'],
        ['transparent', 'Transparent', 'Abstand durchsichtig lassen'],
      ]),
      when((s) => s.fill !== 'transparent', row('Farbe', color('fillColor', 'Füllfarbe'), fillHint)),
    ),
  ];

  // --- Tab „Stil“ ------------------------------------------------------------------

  const swatches = h('div', { class: 'ws-swatches', role: 'radiogroup', 'aria-label': 'Hintergrund' });
  const swatchButtons = [
    ['transparent', 'Transparent', 'ws-swatch-transparent'],
    ['color', 'Eigene Farbe', ''],
    ...Object.entries(GRADIENTS).map(([name, [a, b]]) => [name, `Verlauf ${name}`, '', `linear-gradient(135deg, ${a}, ${b})`]),
  ].map(([value, title, cls, bg]) => {
    const b = h('button', { type: 'button', role: 'radio', class: `ws-swatch ${cls}`, title, 'aria-label': title });
    if (bg) b.style.background = bg;
    b.addEventListener('click', () => {
      current.frame.background = value;
      changed('frame.background');
    });
    swatches.append(b);
    return [value, b];
  });
  syncers.push((s) => {
    for (const [value, b] of swatchButtons) {
      const on = value === s.frame.background;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
      if (value === 'color') b.style.background = s.frame.color;
    }
  });

  const panelStyle = [
    group('Form', row('Ecken', range('radius', { min: 0, max: 64 })), row('Rahmen', range('border.width', { min: 0, max: 16 }), color('border.color', 'Rahmenfarbe', { showHex: false }))),
    group(
      'Hintergrund',
      boolToggle('frame.enabled', 'Rand mit Hintergrund', 'Fläche rund um die Aufnahme, ideal für Präsentationen'),
      when(
        (s) => s.frame.enabled,
        h(
          'div',
          { class: 'ws-sub' },
          row('Rand', range('frame.margin', { min: 0, max: 200 })),
          row('Fläche', swatches),
          when((s) => s.frame.background === 'color', row('Farbe', color('frame.color', 'Hintergrundfarbe'))),
          boolToggle('shadow.enabled', 'Schatten'),
          when(
            (s) => s.shadow.enabled,
            h(
              'div',
              { class: 'ws-sub' },
              row('Weichheit', range('shadow.blur', { min: 0, max: 120 })),
              row('Versatz', range('shadow.offsetY', { min: -40, max: 80 })),
              row(
                'Deckkraft',
                range('shadow.opacity', { min: 0, max: 100, unit: '%', toView: (v) => Math.round(v * 100), fromView: (v) => Math.min(100, v) / 100 }),
              ),
            ),
          ),
        ),
      ),
    ),
  ];

  // --- Tab „Export“ ----------------------------------------------------------------

  const panelExport = [
    group(
      null,
      row(
        'Skalierung',
        segmented('scale', [
          ['auto', 'Auto', 'Pixeldichte des Bildschirms'],
          [1, '1×'],
          [2, '2×'],
          [3, '3×'],
          [4, '4×'],
        ]),
      ),
      row(
        'Format',
        segmented('format', [
          ['png', 'PNG'],
          ['jpeg', 'JPEG'],
          ['webp', 'WebP'],
        ]),
      ),
      when(
        (s) => s.format !== 'png',
        row('Qualität', range('quality', { min: 40, max: 100, unit: '%', toView: (v) => Math.round(v * 100), fromView: (v) => Math.min(100, v) / 100 })),
      ),
    ),
    group('Datei', row('Name', text('filename', 'webshot-{host}-{date}-{time}')), h('p', { class: 'ws-help', text: 'Platzhalter: {host} {title} {tag} {date} {time}' }), boolToggle('saveAs', 'Speicherort jedes Mal wählen')),
  ];

  // --- Tab „Aufnahme“ (nur Popup) -------------------------------------------------------

  const panelCapture = [
    group(
      null,
      row(
        'Danach',
        segmented('afterCapture', [
          ['clipboard', 'Kopieren', 'In die Zwischenablage kopieren'],
          ['editor', 'Editor', 'Im Editor öffnen und nachbearbeiten'],
          ['download', 'Speichern', 'Direkt herunterladen'],
        ]),
      ),
      row(
        'Mehrere',
        segmented('multi', [
          ['union', 'Ein Bild', 'Alle gewählten Ziele in einem gemeinsamen Ausschnitt'],
          ['separate', 'Einzeln', 'Ein eigenes Bild pro gewähltem Ziel'],
        ]),
      ),
      row(
        'Timer',
        segmented('delay', [
          [0, 'Aus'],
          [3, '3 s'],
          [5, '5 s'],
          [10, '10 s'],
        ]),
      ),
      h('p', { class: 'ws-help', text: 'Zeit, um z. B. ein Menü per Hover zu öffnen.' }),
      row(
        'Fixierte',
        segmented('hideFixed', [
          ['auto', 'Auto', 'Nur bei langen, zusammengesetzten Bildern ausblenden – offene Menüs und Dialoge bleiben sichtbar'],
          ['all', 'Ausblenden', 'Immer ausblenden (Sticky-Header, Chat-Buttons, Menüs …)'],
          ['none', 'Zeigen', 'Nie ausblenden'],
        ]),
      ),
      h('p', { class: 'ws-help', text: 'Sticky-Header, Menüs, Dialoge. Auto blendet sie nur bei langen Elementen aus.' }),
    ),
    group(
      null,
      toggle('HD-Modus', {
        hint: 'Echte 2×–4×-Auflösung, große Elemente ohne Scrollen',
        getValue: (s) => s.engine === 'hd',
        setValue: async (on) => {
          if (on) {
            const granted = await chrome.permissions.request({ permissions: ['debugger'] });
            if (!granted) return false;
          }
          current.engine = on ? 'hd' : 'standard';
          return true;
        },
      }),
    ),
  ];

  // --- Tabs zusammensetzen -------------------------------------------------------------

  const tabs = [
    ['padding', 'Abstand', panelPadding],
    ['style', 'Stil', panelStyle],
    ['export', 'Export', panelExport],
    context === 'popup' ? ['capture', 'Aufnahme', panelCapture] : null,
  ].filter(Boolean);

  const storeKey = `webshot.tab.${context}`;
  let activeTab = tabs.some(([id]) => id === storage.get(storeKey)) ? storage.get(storeKey) : tabs[0][0];

  const tablist = h('div', { class: 'ws-tabs', role: 'tablist' });
  const panelsEl = h('div', { class: 'ws-panels' });
  const tabButtons = [];
  const panelNodes = [];
  for (const [id, label, content] of tabs) {
    const b = h('button', { type: 'button', role: 'tab', class: 'ws-tab', id: `ws-tab-${id}`, 'aria-controls': `ws-panel-${id}`, text: label });
    b.addEventListener('click', () => selectTab(id));
    const p = h('div', { class: 'ws-panel', role: 'tabpanel', id: `ws-panel-${id}`, 'aria-labelledby': `ws-tab-${id}` }, ...content);
    tablist.append(b);
    panelsEl.append(p);
    tabButtons.push([id, b]);
    panelNodes.push([id, p]);
  }
  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.findIndex(([id]) => id === activeTab);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
    selectTab(next);
    tabButtons.find(([id]) => id === next)[1].focus();
  });

  function selectTab(id) {
    activeTab = id;
    storage.set(storeKey, id);
    for (const [tid, b] of tabButtons) {
      b.setAttribute('aria-selected', String(tid === id));
      b.tabIndex = tid === id ? 0 : -1;
    }
    for (const [pid, p] of panelNodes) p.hidden = pid !== id;
    panelsEl.scrollTop = 0;
  }

  root.replaceChildren(h('div', { class: 'ws-controls' }, tablist, panelsEl));
  selectTab(activeTab);
  refresh();

  return {
    /** Neue Einstellungen anzeigen (z. B. beim Wechsel der Aufnahme im Editor). */
    setSettings(next) {
      current = next;
      refresh();
    },
    selectTab,
  };
}
