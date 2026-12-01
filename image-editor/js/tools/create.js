// Photo editor, watermark, meme maker and HTML to image.
import { h, icon, toast, loadScript, readImage, canvas, encode, out, rename, sameFormat, clamp, FORMATS, pickFiles, isImage, modal, STAY } from '../core.js?v=e066994';
import { field, group, segmented, check, slider, imageList, eachImage, stage, debounce } from '../ui.js?v=e066994';
import { meta } from '../meta.js?v=e066994';
import { scaleTo } from './basic.js?v=e066994';

/* ---------- text layers ---------- */

// Text drawn on a picture. Positions and sizes are fractions of the picture
// (x, y = centre; size = font height / width), so the same layer draws the
// same on the small preview and the full-size picture.
const FONTS = {
  sans: { label: 'Sans', css: 'Inter, "Segoe UI", Roboto, Arial, sans-serif' },
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Mono', css: 'ui-monospace, Consolas, "Courier New", monospace' },
  impact: { label: 'Poster (Anton)', css: 'Anton, Impact, "Arial Narrow Bold", sans-serif', google: 'Anton' },
  hand: { label: 'Handwriting (Caveat)', css: 'Caveat, "Segoe Print", cursive', google: 'Caveat:wght@700' },
};
// The font's style sheet must have loaded before fonts.load() can find it.
const linked = new Map();
async function useFont(key, sample = 'Aa') {
  const f = FONTS[key];
  if (!f?.google) return;
  if (!linked.has(key)) {
    const link = h('link', { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${f.google}&display=swap` });
    linked.set(key, new Promise((r) => { link.onload = link.onerror = r; }));
    document.head.append(link);
  }
  try {
    await linked.get(key);
    await document.fonts.load(`40px ${f.css.split(',')[0]}`, sample);
  } catch { /* falls back to the next font */ }
}

const newLayer = (o = {}) => ({ text: 'Your text', x: 0.5, y: 0.5, size: 0.08, color: '#ffffff', font: 'sans', bold: true, stroke: true, upper: false, wrap: 0.92, ...o });

// Splits text into lines that fit maxW (keeps the user's own line breaks).
function wrapLines(g, text, maxW) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line.trim() && g.measureText(next).width > maxW) { lines.push(line.trimEnd()); line = word.trimStart(); } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

// Draws one layer; returns its box (in pixels) for hit-testing.
function drawLayer(g, L, W, H) {
  const px = Math.max(4, L.size * W);
  g.save();
  g.font = `${L.bold ? 700 : 400} ${px}px ${FONTS[L.font]?.css || FONTS.sans.css}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = L.upper ? L.text.toUpperCase() : L.text;
  const lines = wrapLines(g, text, (L.wrap || 0.92) * W);
  const lh = px * 1.12;
  // Kept inside the picture, so a caption near the edge of a short picture isn't cut off.
  const cx = L.x * W, top = clamp(L.y * H - (lh * lines.length) / 2, px * 0.08, Math.max(px * 0.08, H - lh * lines.length - px * 0.08));
  lines.forEach((line, i) => {
    const y = top + lh * (i + 0.5);
    if (L.stroke) {
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, px * 0.12);
      g.strokeStyle = L.strokeColor || '#000';
      g.strokeText(line, cx, y);
    } else {
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = px * 0.12; g.shadowOffsetY = px * 0.03;
    }
    g.fillStyle = L.color;
    g.fillText(line, cx, y);
  });
  const w = Math.max(...lines.map((l) => g.measureText(l).width), px);
  g.restore();
  return { x: cx - w / 2, y: top, w, h: lh * lines.length };
}

// Lets the user drag layers on a preview canvas. layersOf() gives the layers,
// boxes() where they were last drawn (canvas pixels). onPick(layer|null, event).
function dragLayers(view, { layersOf, boxes, onPick, onMove }) {
  view.style.touchAction = 'none';
  view.addEventListener('pointerdown', (e) => {
    const r = view.getBoundingClientRect();
    const kx = view.width / r.width, ky = view.height / r.height;
    const px = (e.clientX - r.left) * kx, py = (e.clientY - r.top) * ky;
    const list = layersOf();
    const hit = boxes().map((b, i) => ({ b, i })).reverse().find(({ b, i }) => list[i] && b && px >= b.x - 10 && px <= b.x + b.w + 10 && py >= b.y - 10 && py <= b.y + b.h + 10);
    if (!hit) return onPick?.(null, e);
    e.preventDefault();
    const L = list[hit.i];
    onPick?.(L, null);
    const sx = e.clientX, sy = e.clientY, ox = L.x, oy = L.y;
    const move = (ev) => {
      L.x = clamp(ox + (ev.clientX - sx) / r.width, 0, 1);
      L.y = clamp(oy + (ev.clientY - sy) / r.height, 0, 1);
      onMove();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

// Controls for one text layer; onChange() after each edit.
function layerControls(L, onChange, remove) {
  const set = (k) => (v) => { L[k] = v; onChange(); };
  return h('div', { class: 'stack' },
    field('Text', h('textarea', { class: 'field', rows: 2, oninput: (e) => set('text')(e.target.value) }, L.text)),
    field('Font', h('select', { class: 'field', onchange: async (e) => { await useFont(e.target.value, L.text); set('font')(e.target.value); } },
      Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: k === L.font }, f.label)))),
    field('Size', slider(2, 25, 0.5, Math.round(L.size * 200) / 2, (v) => `${v}%`, (v) => set('size')(v / 100))),
    h('div', { class: 'row2' },
      field('Colour', h('input', { class: 'field field--color', type: 'color', value: L.color, oninput: (e) => set('color')(e.target.value) })),
      group('Style', h('div', { class: 'stack' }, check('Bold', L.bold, set('bold')), check('Outline', L.stroke, set('stroke'))))),
    h('button', { class: 'btn btn--soft btn--block danger', onclick: remove }, icon('trash'), 'Remove this text'));
}

// A smaller copy for on-screen editing (big photos are slow to redraw).
const PREVIEW = 1400;
function previewOf(src, max = PREVIEW) {
  const k = max / Math.max(src.width, src.height);
  return k < 1 ? scaleTo(src, src.width * k, src.height * k) : src;
}

/* ---------- PHOTO EDITOR ---------- */

const ZERO = { bright: 0, contrast: 0, sat: 0, warm: 0, fade: 0, vig: 0, blur: 0, sepia: 0, gray: 0 };
const PRESETS = [
  ['none', 'Original', {}], ['vivid', 'Vivid', { sat: 40, contrast: 12 }], ['warm', 'Golden', { warm: 45, bright: 4 }],
  ['cool', 'Cool', { warm: -40 }], ['mono', 'Mono', { gray: 100 }], ['noir', 'Noir', { gray: 100, contrast: 45, vig: 35 }],
  ['sepia', 'Sepia', { sepia: 80 }], ['fade', 'Matte', { fade: 35, contrast: -12, sat: -10 }], ['retro', 'Retro', { sepia: 35, fade: 22, vig: 30, sat: 10 }],
];
const ADJUST = [['bright', 'Brightness', -60, 60], ['contrast', 'Contrast', -60, 60], ['sat', 'Saturation', -100, 100], ['warm', 'Warmth', -100, 100], ['fade', 'Fade', 0, 80], ['vig', 'Vignette', 0, 100], ['blur', 'Soften', 0, 20]];

const total = (adj, preset) => {
  const p = PRESETS.find((x) => x[0] === preset)?.[2] || {};
  return Object.fromEntries(Object.keys(ZERO).map((k) => [k, (adj[k] || 0) + (p[k] || 0)]));
};

// src with the adjustments, on a new canvas of the same size.
function adjusted(src, a) {
  const w = src.width, hh = src.height;
  const c = canvas(w, hh), g = c.getContext('2d');
  // Blur is per 1000 px of width, so the preview matches the saved picture.
  g.filter = `brightness(${1 + a.bright / 100}) contrast(${1 + a.contrast / 100}) saturate(${1 + a.sat / 100}) sepia(${a.sepia / 100}) grayscale(${a.gray / 100})${a.blur ? ` blur(${(a.blur / 10) * (w / 1000)}px)` : ''}`;
  g.drawImage(src, 0, 0);
  g.filter = 'none';
  if (a.warm) {
    g.globalCompositeOperation = 'soft-light';
    g.fillStyle = a.warm > 0 ? `rgba(255,150,40,${a.warm / 140})` : `rgba(40,140,255,${-a.warm / 140})`;
    g.fillRect(0, 0, w, hh);
  }
  if (a.fade) {
    g.globalCompositeOperation = 'lighten';
    g.fillStyle = `rgba(60,60,60,${a.fade / 100})`;
    g.fillRect(0, 0, w, hh);
  }
  if (a.vig) {
    g.globalCompositeOperation = 'source-over';
    const r = Math.hypot(w, hh) / 2;
    const grad = g.createRadialGradient(w / 2, hh / 2, r * 0.35, w / 2, hh / 2, r);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${a.vig / 110})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, hh);
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

// Pen strokes: points are fractions of the picture, width a fraction of its width.
function drawStrokes(g, strokes, W, H) {
  g.save();
  g.lineCap = g.lineJoin = 'round';
  for (const s of strokes) {
    g.strokeStyle = s.color;
    g.lineWidth = s.width * W;
    g.beginPath();
    s.pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * W, y * H));
    if (s.pts.length === 1) g.lineTo(s.pts[0][0] * W + 0.1, s.pts[0][1] * H);
    g.stroke();
  }
  g.restore();
}

const photoEditor = {
  ...meta('photo-editor'), action: 'Save photo', busyText: 'Saving…', wide: true,
  async setup(ctx) {
    const src = await readImage(ctx.items[0].file);
    const small = previewOf(src);
    const s = ctx.state = { src, adj: { ...ZERO }, preset: 'none', layers: [], strokes: [], sel: null, tab: 'adjust', pen: { color: '#ffffff', width: 0.01 }, fmt: 'same' };
    const view = canvas(small.width, small.height);
    let boxes = [];
    let base = null; // the adjusted preview, kept until an adjustment changes
    let showOriginal = false;
    const paint = () => {
      const g = view.getContext('2d');
      if (showOriginal) { g.drawImage(small, 0, 0); return; }
      base ||= adjusted(small, total(s.adj, s.preset));
      g.clearRect(0, 0, view.width, view.height);
      g.drawImage(base, 0, 0);
      drawStrokes(g, s.strokes, view.width, view.height);
      boxes = s.layers.map((L) => drawLayer(g, L, view.width, view.height));
      const b = s.tab === 'text' && boxes[s.layers.indexOf(s.sel)];
      if (b) { g.save(); g.setLineDash([8, 6]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(b.x - 8, b.y - 4, b.w + 16, b.h + 8); g.restore(); }
    };
    const regrade = () => { base = null; paint(); };
    const compare = h('button', { class: 'btn btn--soft compare', type: 'button' }, 'Hold to compare');
    const press = (v) => () => { showOriginal = v; paint(); };
    compare.addEventListener('pointerdown', press(true));
    ['pointerup', 'pointerleave'].forEach((ev) => compare.addEventListener(ev, press(false)));
    const st = stage();
    st.style.position = 'relative';
    st.append(view, compare);
    ctx.main.append(st);

    // Text tab: drag a text to move it. Draw tab: drag to paint.
    dragLayers(view, {
      layersOf: () => (s.tab === 'text' ? s.layers : []), boxes: () => boxes,
      onPick: (L, e) => {
        if (s.tab === 'draw' && e) return startStroke(e);
        if (s.tab === 'text' && L !== s.sel) { s.sel = L; drawSide(); paint(); }
      },
      onMove: paint,
    });
    const startStroke = (e) => {
      const r = view.getBoundingClientRect();
      const at = (ev) => [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)];
      const stroke = { color: s.pen.color, width: s.pen.width, pts: [at(e)] };
      s.strokes.push(stroke);
      paint();
      const move = (ev) => { stroke.pts.push(at(ev)); paint(); };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); drawSide(); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };

    let thumb;
    const panes = {
      adjust: () => [
        ...ADJUST.map(([k, label, min, max]) => field(label, slider(min, max, 1, s.adj[k], (v) => (v > 0 && min < 0 ? '+' : '') + v, (v) => { s.adj[k] = v; regrade(); }))),
        h('button', { class: 'btn btn--soft btn--block', onclick: () => { s.adj = { ...ZERO }; regrade(); drawSide(); } }, icon('undo'), 'Reset adjustments'),
      ],
      filters: () => {
        thumb ||= previewOf(small, 160);
        return [h('div', { class: 'filters' }, PRESETS.map(([id, label]) =>
          h('button', { type: 'button', class: 'filter' + (s.preset === id ? ' on' : ''), onclick: () => { s.preset = id; regrade(); drawSide(); } }, adjusted(thumb, total({}, id)), label))),
        h('p', { class: 'muted small' }, 'A filter adds to your own adjustments.')];
      },
      text: () => [
        h('button', { class: 'btn btn--solid btn--block', onclick: () => { s.sel = newLayer({ y: clamp(0.5 - s.layers.length * 0.12, 0.08, 0.92) }); s.layers.push(s.sel); paint(); drawSide(); } }, icon('plus'), 'Add text'),
        s.sel ? layerControls(s.sel, paint, () => { s.layers.splice(s.layers.indexOf(s.sel), 1); s.sel = s.layers.at(-1) || null; paint(); drawSide(); })
          : h('p', { class: 'muted small' }, s.layers.length ? 'Click a text on the picture to change it. Drag it to move it.' : 'Add text, then drag it where you want it.'),
      ],
      draw: () => [
        field('Pen colour', h('input', { class: 'field field--color', type: 'color', value: s.pen.color, oninput: (e) => { s.pen.color = e.target.value; } })),
        field('Pen size', slider(1, 40, 1, Math.round(s.pen.width * 400), (v) => `${v}`, (v) => { s.pen.width = v / 400; })),
        h('p', { class: 'muted small' }, 'Draw on the picture with your mouse or finger.'),
        h('div', { class: 'btn-grid' },
          h('button', { class: 'btn btn--soft', disabled: !s.strokes.length, onclick: () => { s.strokes.pop(); paint(); drawSide(); } }, icon('undo'), 'Undo'),
          h('button', { class: 'btn btn--soft', disabled: !s.strokes.length, onclick: () => { s.strokes = []; paint(); drawSide(); } }, icon('trash'), 'Clear')),
      ],
    };
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    const pane = h('div', { class: 'stack' });
    const drawSide = () => {
      tabs.replaceChildren(...[['adjust', 'Adjust'], ['filters', 'Filters'], ['text', 'Text'], ['draw', 'Draw']].map(([id, label]) =>
        h('button', { type: 'button', role: 'tab', class: s.tab === id ? 'on' : '', 'aria-selected': String(s.tab === id), onclick: () => { s.tab = id; view.style.cursor = id === 'draw' ? 'crosshair' : id === 'text' ? 'move' : ''; drawSide(); paint(); } }, label)));
      pane.replaceChildren(...panes[s.tab]());
    };
    ctx.side.append(tabs, pane, group('Save as', segmented([['same', 'Original'], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], s.fmt, (v) => { s.fmt = v; })));
    drawSide();
    paint();
  },
  async run(ctx) {
    const s = ctx.state;
    const c = adjusted(s.src, total(s.adj, s.preset));
    const g = c.getContext('2d');
    drawStrokes(g, s.strokes, c.width, c.height);
    for (const L of s.layers) drawLayer(g, L, c.width, c.height);
    const item = ctx.items[0];
    const fmt = s.fmt === 'same' ? sameFormat(item.file) : s.fmt;
    return { files: [out(rename(item.name, FORMATS[fmt].ext, 'edited'), await encode(c, fmt, 0.93))], title: 'Your photo is ready' };
  },
};

/* ---------- WATERMARK ---------- */

const SPOTS = ['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br'];
const SPOT_NAMES = { tl: 'Top left', t: 'Top', tr: 'Top right', l: 'Left', c: 'Middle', r: 'Right', bl: 'Bottom left', b: 'Bottom', br: 'Bottom right' };

// Draws the watermark on a W×H context.
function stamp(g, W, H, s) {
  const m = s.margin * Math.min(W, H);
  const rot = (s.angle * Math.PI) / 180;
  const place = (w, hh, draw) => {
    if (s.spot === 'tile') {
      const stepX = w * 1.6 + m + 20, stepY = hh * 3.2 + m;
      for (let y = 0, row = 0; y < H + stepY; y += stepY, row++) {
        for (let x = (row % 2) * stepX / 2; x < W + stepX; x += stepX) draw(x, y);
      }
      return;
    }
    const col = s.spot.endsWith('l') ? 0 : s.spot.endsWith('r') ? 2 : 1;
    const row = s.spot.startsWith('t') ? 0 : s.spot.startsWith('b') ? 2 : 1;
    // A turned stamp takes more room; keep all of it inside the picture.
    const bw = Math.abs(w * Math.cos(rot)) + Math.abs(hh * Math.sin(rot)), bh = Math.abs(w * Math.sin(rot)) + Math.abs(hh * Math.cos(rot));
    draw([m + bw / 2, W / 2, W - m - bw / 2][col], [m + bh / 2, H / 2, H - m - bh / 2][row]);
  };
  g.save();
  g.globalAlpha = s.opacity;
  if (s.mode === 'text') {
    const px = s.size * W;
    g.font = `${s.bold ? 700 : 400} ${px}px ${FONTS[s.font].css}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    place(g.measureText(s.text).width, px, (x, y) => {
      g.save(); g.translate(x, y); g.rotate(rot);
      if (s.shadow) { g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = px * 0.15; }
      g.fillStyle = s.color; g.fillText(s.text, 0, 0); g.restore();
    });
  } else if (s.logo) {
    const w = s.size * 3 * W, hh = w * s.logo.height / s.logo.width;
    place(w, hh, (x, y) => { g.save(); g.translate(x, y); g.rotate(rot); g.drawImage(s.logo, -w / 2, -hh / 2, w, hh); g.restore(); });
  }
  g.restore();
}

const watermark = {
  ...meta('watermark'), multiple: true, action: 'Add watermark', busyText: 'Stamping…', wide: true,
  setup(ctx) {
    const s = ctx.state = { mode: 'text', text: '© My Photos', font: 'sans', bold: true, color: '#ffffff', size: 0.05, opacity: 0.7, angle: 0, spot: 'br', margin: 0.03, shadow: true, logo: null, at: 0 };
    const view = canvas(10, 10);
    const st = stage(); st.show(view);
    let cache = { item: null, img: null };
    const paint = debounce(async () => {
      const item = ctx.items[Math.min(s.at, ctx.items.length - 1)];
      if (cache.item !== item) cache = { item, img: previewOf(await readImage(item.file).catch(() => canvas(10, 10))) };
      const img = cache.img;
      view.width = img.width; view.height = img.height;
      const g = view.getContext('2d');
      g.drawImage(img, 0, 0);
      stamp(g, img.width, img.height, s);
    }, 40);
    const nav = h('p', { class: 'muted small center' });
    const drawNav = () => { nav.textContent = ctx.items.length > 1 ? `Showing picture ${s.at + 1} of ${ctx.items.length}. Click a picture below to see it.` : ''; };
    const list = imageList(ctx, {
      onChange: () => { s.at = 0; paint(); drawNav(); },
      decorate: (card, it) => card.addEventListener('click', (e) => { if (e.target.closest('button')) return; s.at = ctx.items.indexOf(it); paint(); drawNav(); }),
    });
    ctx.main.append(st, nav, list);

    const set = (k) => (v) => { s[k] = v; paint(); };
    const textBox = h('div', { class: 'stack' },
      field('Text', h('input', { class: 'field', value: s.text, oninput: (e) => set('text')(e.target.value) })),
      h('div', { class: 'row2' },
        field('Font', h('select', { class: 'field', onchange: async (e) => { await useFont(e.target.value, s.text); set('font')(e.target.value); } }, Object.entries(FONTS).map(([k, f]) => h('option', { value: k }, f.label)))),
        field('Colour', h('input', { class: 'field field--color', type: 'color', value: s.color, oninput: (e) => set('color')(e.target.value) }))),
      check('Bold', s.bold, set('bold')), check('Soft shadow (easier to read)', s.shadow, set('shadow')));
    const logoName = h('span', { class: 'muted small' }, 'No logo chosen yet.');
    const logoBox = h('div', { class: 'stack', hidden: true },
      h('button', { class: 'btn btn--soft btn--block', onclick: async () => {
        const [f] = (await pickFiles({ accept: 'image/*' })).filter(isImage);
        if (!f) return;
        try { s.logo = await readImage(f, { maxSide: 1600 }); logoName.textContent = f.name; ctx.action.disabled = false; paint(); } catch (err) { toast(err.message, 'bad'); }
      } }, icon('image'), 'Choose your logo'), logoName,
      h('p', { class: 'muted small' }, 'A PNG with a see-through background looks best.'));
    const spots = h('div', { class: 'spots', role: 'radiogroup', 'aria-label': 'Position' });
    const drawSpots = () => spots.replaceChildren(
      ...SPOTS.map((p) => h('button', { type: 'button', class: s.spot === p ? 'on' : '', role: 'radio', 'aria-checked': String(s.spot === p), 'aria-label': SPOT_NAMES[p], title: SPOT_NAMES[p], onclick: () => { s.spot = p; drawSpots(); paint(); } })),
      h('button', { type: 'button', class: 'spots__tile' + (s.spot === 'tile' ? ' on' : ''), role: 'radio', 'aria-checked': String(s.spot === 'tile'), onclick: () => { s.spot = 'tile'; drawSpots(); paint(); } }, 'Repeat all over'));
    drawSpots();
    ctx.side.append(
      group('Watermark', segmented([['text', 'Text'], ['logo', 'Logo']], s.mode, (v) => { s.mode = v; textBox.hidden = v !== 'text'; logoBox.hidden = v !== 'logo'; ctx.action.disabled = v === 'logo' && !s.logo; paint(); })),
      textBox, logoBox,
      group('Position', spots),
      field('Size', slider(1, 30, 0.5, s.size * 100, (v) => `${v}%`, (v) => set('size')(v / 100))),
      field('Strength', slider(5, 100, 5, s.opacity * 100, (v) => `${v}%`, (v) => set('opacity')(v / 100))),
      field('Angle', slider(-90, 90, 5, s.angle, (v) => `${v}°`, set('angle'))),
      field('Distance from the edge', slider(0, 15, 0.5, s.margin * 100, (v) => `${v}%`, (v) => set('margin')(v / 100))));
    drawNav();
    paint();
  },
  async run(ctx) {
    const s = ctx.state;
    if (s.mode === 'logo' && !s.logo) throw new Error('Choose your logo first.');
    const files = await eachImage(ctx, 'Stamping', async (it) => {
      const c = await readImage(it.file);
      stamp(c.getContext('2d'), c.width, c.height, s);
      const fmt = sameFormat(it.file);
      return out(rename(it.name, FORMATS[fmt].ext, 'watermarked'), await encode(c, fmt, 0.93));
    });
    return { files, zipName: 'watermarked-images.zip', title: files.length > 1 ? 'Your images are stamped' : 'Your image is stamped' };
  },
};

/* ---------- MEME MAKER ---------- */

const meme = {
  ...meta('meme'), action: 'Save meme', busyText: 'Saving…', wide: true,
  async setup(ctx) {
    await useFont('impact', 'MEME');
    const src = await readImage(ctx.items[0].file);
    const small = previewOf(src);
    const cap = (o) => newLayer({ font: 'impact', bold: false, size: 0.1, upper: true, ...o });
    const s = ctx.state = { src, layers: [cap({ text: 'Top text', y: 0.1 }), cap({ text: 'Bottom text', y: 0.9 })] };
    const view = canvas(small.width, small.height);
    let boxes = [];
    const paint = () => {
      const g = view.getContext('2d');
      g.drawImage(small, 0, 0);
      boxes = s.layers.map((L) => drawLayer(g, L, view.width, view.height));
    };
    view.style.cursor = 'move';
    dragLayers(view, { layersOf: () => s.layers, boxes: () => boxes, onMove: paint });
    const st = stage(); st.show(view);
    ctx.main.append(st, h('p', { class: 'muted small center' }, 'Drag a caption to move it.'));

    const list = h('div', { class: 'stack' });
    const drawList = () => list.replaceChildren(...s.layers.map((L, i) => h('div', { class: 'stack' },
      field(i === 0 ? 'Top text' : i === 1 ? 'Bottom text' : `Caption ${i + 1}`, h('textarea', { class: 'field', rows: 2, oninput: (e) => { L.text = e.target.value; paint(); } }, L.text)),
      i > 1 && h('button', { class: 'linkbtn danger', onclick: () => { s.layers.splice(i, 1); drawList(); paint(); } }, 'Remove this caption'))));
    drawList();
    const all = (k) => (v) => { s.layers.forEach((L) => { L[k] = v; }); s.style[k] = v; paint(); };
    s.style = {};
    ctx.side.append(list,
      h('button', { class: 'btn btn--soft btn--block', onclick: () => { s.layers.push(cap({ text: 'More text', ...s.style })); drawList(); paint(); } }, icon('plus'), 'Add a caption'),
      field('Text size', slider(4, 20, 0.5, 10, (v) => `${v}%`, (v) => all('size')(v / 100))),
      h('div', { class: 'row2' },
        field('Text colour', h('input', { class: 'field field--color', type: 'color', value: '#ffffff', oninput: (e) => all('color')(e.target.value) })),
        field('Outline', h('input', { class: 'field field--color', type: 'color', value: '#000000', oninput: (e) => all('strokeColor')(e.target.value) }))),
      check('CAPITAL LETTERS', true, all('upper')),
      h('p', { class: 'muted small' }, 'Use a picture you took or are allowed to use.'));
    paint();
  },
  async run(ctx) {
    const s = ctx.state;
    const c = canvas(s.src.width, s.src.height);
    const g = c.getContext('2d');
    g.drawImage(s.src, 0, 0);
    for (const L of s.layers) drawLayer(g, L, c.width, c.height);
    return { files: [out(rename(ctx.items[0].name, 'jpg', 'meme'), await encode(c, 'jpg', 0.92))], title: 'Your meme is ready' };
  },
};

/* ---------- HTML TO IMAGE ---------- */

const CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; font-src data: blob:; media-src data: blob:";
const NO_BARS = 'html { scrollbar-width: none; } html::-webkit-scrollbar { display: none; }';
const FETCH_ATTRS = /^(src|poster|background|lowsrc|dynsrc|data|icon|manifest|ping|xlink:href|href|srcset|imagesrcset)$/i;
const wait = (p, ms = 8000) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

// Takes out everything that could run, navigate or fetch from the web: a
// pasted page could hold tracking pictures. Pictures inside the file
// (data: addresses) still show.
function cleanHtml(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, portal, meta[http-equiv], base, link').forEach((el) => el.remove());
  let blocked = 0;
  const ok = (v) => /^\s*(data:|blob:|#|$)/i.test(v || '');
  const css = (t) => t.replace(/@import[^;]*;?/gi, () => (blocked++, ''))
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, q, u) => (ok(u) ? m : (blocked++, 'url("data:,")')));
  for (const el of d.querySelectorAll('style')) el.textContent = css(el.textContent);
  for (const el of d.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (/^on/.test(n) || /^\s*(javascript|vbscript):/i.test(a.value)) el.removeAttribute(a.name);
      else if (n === 'style' && /url\(|@import/i.test(a.value)) el.setAttribute('style', css(a.value));
      else if (n === 'href' && /^(a|area)$/i.test(el.localName)) continue; // links don't load anything
      else if (FETCH_ATTRS.test(n) && !ok(a.value)) { blocked++; el.removeAttribute(a.name); }
    }
    if (el.getAttribute('loading') === 'lazy') el.removeAttribute('loading');
  }
  d.head.prepend(Object.assign(d.createElement('meta'), { httpEquiv: 'Content-Security-Policy', content: CSP }));
  d.head.append(Object.assign(d.createElement('style'), { textContent: NO_BARS }));
  if (!d.querySelector('meta[charset]')) d.head.prepend(Object.assign(d.createElement('meta'), { charset: 'utf-8' }));
  return { html: '<!DOCTYPE html>' + d.documentElement.outerHTML, blocked };
}

async function htmlText(item) {
  if (item.html != null) return item.html;
  const buf = await item.file.arrayBuffer();
  const cs = new TextDecoder('latin1').decode(buf.slice(0, 2048)).match(/charset=["']?([\w-]+)/i)?.[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder().decode(buf); }
}

// Lays the page out in a hidden frame (sandboxed: nothing in it can run) and draws it.
async function htmlShot(html, { width, full, height, scale }) {
  await loadScript('vendor/html2canvas/html2canvas.min.js');
  // For the whole page, start short so the page's own height is what's measured.
  const fr = h('iframe', { class: 'html-frame', sandbox: 'allow-same-origin', 'aria-hidden': 'true', tabindex: '-1', style: { width: width + 'px', height: (full ? 50 : height) + 'px' } });
  const loaded = new Promise((r) => fr.addEventListener('load', r, { once: true }));
  fr.srcdoc = html;
  document.body.append(fr);
  try {
    await wait(loaded);
    const doc = fr.contentDocument;
    await Promise.all([...doc.images].map((im) => (im.complete ? null : wait(new Promise((r) => { im.onload = im.onerror = r; }), 5000))));
    if (doc.fonts) await wait(doc.fonts.ready, 5000);
    const root = doc.documentElement;
    const hgt = full ? clamp(Math.max(root.scrollHeight, doc.body?.scrollHeight || 0), 50, 16000) : height;
    fr.style.height = hgt + 'px';
    // A canvas from the frame's own document, so fonts the page brings along are used.
    const c = doc.createElement('canvas');
    c.width = Math.ceil(width * scale);
    c.height = Math.ceil(hgt * scale);
    await window.html2canvas(root, { canvas: c, x: 0, y: 0, width, height: hgt, scale, logging: false, backgroundColor: '#ffffff', windowWidth: width, windowHeight: hgt, scrollX: 0, scrollY: 0 });
    const res = canvas(c.width, c.height);
    res.getContext('2d').drawImage(c, 0, 0);
    return res;
  } finally { fr.remove(); }
}

const htmlToImage = {
  ...meta('html-to-image'), action: 'Make image', busyText: 'Drawing the page…', wide: true,
  accept: { accept: '.html,.htm,.xhtml,text/html', test: (f) => /\.(x?html?)$/i.test(f.name) || f.type === 'text/html', label: 'saved web page' },
  dropExtra: (start) => [
    h('button', { class: 'btn btn--ghost', type: 'button', onclick: async () => {
      const html = await modal({
        title: 'Paste HTML', okText: 'Use this HTML', wide: true,
        body: (m) => {
          const area = h('textarea', { class: 'field html-paste', rows: 12, placeholder: '<h1 style="color:teal">Hello</h1>', 'aria-label': 'HTML', spellcheck: 'false' });
          m.value = () => (area.value.trim() ? area.value : (toast('Paste some HTML first.', 'bad'), STAY));
          setTimeout(() => area.focus(), 0);
          return area;
        },
      });
      if (html) start([{ name: 'pasted.html', html, size: html.length }]);
    } }, icon('paste'), 'Paste HTML'),
  ],
  async setup(ctx) {
    const item = ctx.items[0];
    const s = ctx.state = { width: 1280, full: true, height: 800, scale: 1, fmt: 'png' };
    const { html, blocked } = cleanHtml(await htmlText(item));
    s.html = html;
    const view = h('iframe', { class: 'html-view', sandbox: '', title: 'Preview of ' + item.name });
    view.srcdoc = html;
    ctx.main.append(view, blocked > 0 && h('p', { class: 'muted small' }, `${blocked} link${blocked > 1 ? 's' : ''} to pictures, styles or fonts on the web ${blocked > 1 ? 'were' : 'was'} left out, so nothing is fetched from other websites.`));
    const heightField = field('Height', h('div', { class: 'unit' }, h('input', { class: 'field', type: 'number', min: 100, max: 16000, value: s.height, oninput: (e) => { s.height = +e.target.value || 800; } }), h('span', {}, 'px')));
    heightField.hidden = true;
    ctx.side.append(
      group('Screen width', segmented([[1280, 'Desktop'], [768, 'Tablet'], [390, 'Phone']], s.width, (v) => { s.width = v; })),
      group('How much', segmented([[true, 'Whole page'], [false, 'Set height']], s.full, (v) => { s.full = v; heightField.hidden = v; })),
      heightField,
      group('Sharpness', segmented([[1, 'Normal'], [2, 'Sharp (2×)']], s.scale, (v) => { s.scale = v; })),
      group('Save as', segmented([['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']], s.fmt, (v) => { s.fmt = v; })),
      h('p', { class: 'muted small' }, 'Scripts on the page don’t run and nothing is loaded from the web, so the picture shows the page as written.'));
  },
  async run(ctx) {
    const s = ctx.state;
    const c = await htmlShot(s.html, s);
    return { files: [out(rename(ctx.items[0].name, FORMATS[s.fmt].ext), await encode(c, s.fmt, 0.92))], title: 'Your image is ready', note: `${c.width} × ${c.height} pixels.` };
  },
};

export const CREATE = [photoEditor, watermark, meme, htmlToImage];
