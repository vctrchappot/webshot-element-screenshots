// Einstellungs-Formular, geteilt von Popup und Editor.

import { GRADIENTS } from './settings.js';

const SIDES = [
  ['top', 'Oben'],
  ['right', 'Rechts'],
  ['bottom', 'Unten'],
  ['left', 'Links'],
];

function get(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

function set(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => o[k], obj);
  target[last] = value;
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

const ICON_LINK =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
const ICON_UNLINK =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/></svg>';

function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstChild;
}

/**
 * @param {HTMLElement} root
 * @param {object} settings  wird direkt verändert
 * @param {{context: 'popup'|'editor', onChange: (s: object, path: string) => void}} options
 */
export function mountControls(root, settings, { context = 'popup', onChange = () => {} } = {}) {
  const syncers = [];
  const conditions = [];
  let current = settings;

  const changed = (path) => {
    refresh();
    onChange(current, path);
  };
  const refresh = () => {
    for (const s of syncers) s(current);
    for (const [node, pred] of conditions) node.hidden = !pred(current);
  };
  const when = (pred, node) => {
    conditions.push([node, pred]);
    return node;
  };

  // --- Bausteine -----------------------------------------------------------

  const section = (title, ...children) =>
    h('section', { class: 'ws-section' }, h('h3', { class: 'ws-section-title', text: title }), ...children);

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
      if (document.activeElement !== num) num.value = String(Math.round(v * 100) / 100);
    });
    return h('div', { class: 'ws-range-wrap' }, input, h('label', { class: 'ws-num-wrap' }, num, h('span', { class: 'ws-unit', text: unit })));
  };

  const color = (path, label) => {
    const input = h('input', { type: 'color', class: 'ws-color', 'aria-label': label || path, title: label || 'Farbe wählen' });
    input.addEventListener('input', () => {
      set(current, path, input.value);
      changed(path);
    });
    syncers.push((s) => (input.value = get(s, path)));
    return input;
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

  const segmented = (path, options, { onPick } = {}) => {
    const wrap = h('div', { class: 'ws-seg', role: 'radiogroup' });
    const buttons = options.map(([value, label, title]) => {
      const b = h('button', { type: 'button', role: 'radio', class: 'ws-seg-btn', text: label, title });
      b.addEventListener('click', () => {
        set(current, path, value);
        onPick?.(value);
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

  // --- Abstand ---------------------------------------------------------------

  const setAllPadding = (v) => {
    for (const [k] of SIDES) current.padding[k] = v;
  };

  const linkBtn = h('button', { type: 'button', class: 'ws-icon-btn', title: 'Seiten verknüpfen / einzeln einstellen' });
  linkBtn.addEventListener('click', () => {
    current.paddingLinked = !current.paddingLinked;
    if (current.paddingLinked) setAllPadding(current.padding.top);
    changed('paddingLinked');
  });
  syncers.push((s) => {
    linkBtn.replaceChildren(svg(s.paddingLinked ? ICON_LINK : ICON_UNLINK));
    linkBtn.classList.toggle('active', s.paddingLinked);
    linkBtn.setAttribute('aria-pressed', String(s.paddingLinked));
  });

  // Bei verknüpften Seiten wirkt der Regler auf alle vier Seiten.
  const linkedRange = range('padding.top', { min: 0, max: 200, after: () => setAllPadding(current.padding.top) });

  const sidesGrid = h(
    'div',
    { class: 'ws-sides' },
    SIDES.map(([k, label]) => {
      const num = h('input', { type: 'number', min: 0, step: 1, class: 'ws-num', 'aria-label': `Abstand ${label}` });
      num.addEventListener('input', () => {
        const v = Number(num.value);
        if (num.value === '' || !Number.isFinite(v)) return;
        current.padding[k] = Math.max(0, v);
        changed('padding');
      });
      syncers.push((s) => document.activeElement !== num && (num.value = String(s.padding[k])));
      return h('label', { class: 'ws-side' }, h('span', { text: label }), h('span', { class: 'ws-num-wrap' }, num, h('span', { class: 'ws-unit', text: 'px' })));
    }),
  );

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

  const paddingSection = h(
    'section',
    { class: 'ws-section' },
    h('div', { class: 'ws-section-head' }, h('h3', { class: 'ws-section-title', text: 'Abstand' }), linkBtn),
    when((s) => s.paddingLinked, linkedRange),
    when((s) => !s.paddingLinked, sidesGrid),
    presets,
    row(
      'Füllung',
      segmented('fill', [
        ['page', 'Seite', 'Echten Seiteninhalt rund um das Element aufnehmen'],
        ['color', 'Farbe', 'Abstand mit einer Farbe füllen'],
        ['transparent', 'Transparent', 'Abstand durchsichtig lassen'],
      ]),
    ),
    when(
      (s) => s.fill !== 'transparent',
      row('', h('span', { class: 'ws-inline' }, color('fillColor', 'Füllfarbe'), h('small', { class: 'ws-muted', text: '' }))),
    ),
  );
  const fillHint = paddingSection.querySelector('.ws-inline small');
  syncers.push((s) => {
    fillHint.textContent = s.fill === 'page' ? 'Farbe, falls der Seitenrand erreicht wird' : 'Füllfarbe des Abstands';
  });

  // --- Form ------------------------------------------------------------------

  const shapeSection = section(
    'Form',
    row('Ecken', range('radius', { min: 0, max: 64 })),
    row('Rahmen', range('border.width', { min: 0, max: 16 }), color('border.color', 'Rahmenfarbe')),
  );

  // --- Hintergrund & Schatten -----------------------------------------------

  const swatches = h('div', { class: 'ws-swatches', role: 'radiogroup', 'aria-label': 'Hintergrund' });
  const swatchItems = [
    ['transparent', 'Transparent', 'ws-swatch-transparent'],
    ['color', 'Eigene Farbe', 'ws-swatch-color'],
    ...Object.entries(GRADIENTS).map(([name, [a, b]]) => [name, `Verlauf ${name}`, '', `linear-gradient(135deg, ${a}, ${b})`]),
  ];
  const swatchButtons = swatchItems.map(([value, title, cls, bg]) => {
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

  const frameSection = section(
    'Hintergrund & Schatten',
    boolToggle('frame.enabled', 'Hintergrund-Rand', 'Fläche rund um die Aufnahme'),
    when(
      (s) => s.frame.enabled,
      h(
        'div',
        { class: 'ws-group' },
        row('Rand', range('frame.margin', { min: 0, max: 200 })),
        row('Fläche', swatches),
        when((s) => s.frame.background === 'color', row('', color('frame.color', 'Hintergrundfarbe'))),
        boolToggle('shadow.enabled', 'Schatten'),
        when(
          (s) => s.shadow.enabled,
          h(
            'div',
            { class: 'ws-group' },
            row('Weichheit', range('shadow.blur', { min: 0, max: 120 })),
            row('Versatz', range('shadow.offsetY', { min: -40, max: 80 })),
            row(
              'Deckkraft',
              range('shadow.opacity', {
                min: 0,
                max: 100,
                unit: '%',
                toView: (v) => Math.round(v * 100),
                fromView: (v) => Math.min(100, v) / 100,
              }),
            ),
          ),
        ),
      ),
    ),
  );

  // --- Export ------------------------------------------------------------------

  const exportSection = section(
    'Export',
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
      row(
        'Qualität',
        range('quality', {
          min: 40,
          max: 100,
          unit: '%',
          toView: (v) => Math.round(v * 100),
          fromView: (v) => Math.min(100, v) / 100,
        }),
      ),
    ),
    row('Dateiname', text('filename', 'webshot-{host}-{date}-{time}')),
    h('p', { class: 'ws-help', text: 'Platzhalter: {host} {title} {tag} {date} {time}' }),
    boolToggle('saveAs', 'Speicherort jedes Mal wählen'),
  );

  // --- Aufnahme (nur Popup) ---------------------------------------------------

  const captureSection =
    context === 'popup'
      ? section(
          'Aufnahme',
          row(
            'Danach',
            segmented('afterCapture', [
              ['editor', 'Editor', 'Im Editor öffnen und nachbearbeiten'],
              ['download', 'Speichern', 'Direkt herunterladen'],
              ['clipboard', 'Kopieren', 'In die Zwischenablage kopieren'],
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
        )
      : null;

  root.replaceChildren(...[paddingSection, shapeSection, frameSection, exportSection, captureSection].filter(Boolean));
  refresh();

  return {
    /** Neue Einstellungen anzeigen (z. B. beim Wechsel der Aufnahme im Editor). */
    setSettings(next) {
      current = next;
      refresh();
    },
  };
}
