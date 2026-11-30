// Shared plumbing for every tool: reading images, canvases, downloads, the
// busy overlay, dialogs and small DOM helpers.

/* ---------- DOM ---------- */

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, val) : (el.style[p] = val);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}

// Tool modules add their own icons: registerIcons({ name: '<path …/>' }) (24×24, stroke).
export function registerIcons(map) {
  for (const [k, body] of Object.entries(map)) ICONS[k] = svg(body);
}

export function icon(name) {
  const span = document.createElement('span');
  span.className = 'ic';
  span.innerHTML = ICONS[name] || '';
  return span;
}

const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICONS = {
  upload: svg('<path d="M12 16V4"/><path d="m6 10 6-6 6 6"/><path d="M4 20h16"/>'),
  download: svg('<path d="M12 4v12"/><path d="m6 10 6 6 6-6"/><path d="M4 20h16"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  trash: svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>'),
  back: svg('<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>'),
  text: svg('<path d="M4 7V4h16v3"/><path d="M12 4v16"/><path d="M9 20h6"/>'),
  image: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>'),
  pen: svg('<path d="M3 21c4-1 6-4 9-8l5-5a2 2 0 0 0-3-3l-5 5c-4 3-7 5-8 9"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>'),
  arrow: svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  star: svg('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>'),
  bolt: svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  heart: svg('<path d="M12 21s-7.5-4.6-9.5-9.3C1.2 8.4 3.3 5 6.8 5c2 0 3.6 1.1 5.2 3 1.6-1.9 3.2-3 5.2-3 3.5 0 5.6 3.4 4.3 6.7C19.5 16.4 12 21 12 21Z"/>'),
  grid: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  pages: svg('<rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/>'),
  copy: svg('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'),
  rotateLeft: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  rotateRight: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  flipH: svg('<path d="M12 3v18"/><path d="M8 7 3 12l5 5Z"/><path d="m16 7 5 5-5 5Z"/>'),
  flipV: svg('<path d="M3 12h18"/><path d="M7 8l5-5 5 5Z"/><path d="m7 16 5 5 5-5Z"/>'),
  link: svg('<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>'),
  paste: svg('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h4"/>'),
  sparkle: svg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m6 6 2 2M16 16l2 2M6 18l2-2M16 8l2-2"/>'),
  // The tools
  compress: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m9 9 3 3 3-3"/><path d="m9 15 3-3 3 3"/>'),
  resize: svg('<rect x="3" y="11" width="10" height="10" rx="1.5"/><path d="M13 3h8v8"/><path d="m21 3-7 7"/>'),
  crop: svg('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  toJpg: svg('<rect x="3" y="5" width="11" height="14" rx="2"/><path d="M17 12h4"/><path d="m19 10 2 2-2 2"/><path d="m6 15 2-3 2 2 1-1"/>'),
  fromJpg: svg('<rect x="10" y="5" width="11" height="14" rx="2"/><path d="M3 12h4"/><path d="m5 10 2 2-2 2"/><path d="m13 15 2-3 2 2 1-1"/>'),
  photoEditor: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" stroke="none" opacity=".35"/><path d="M12 7v10"/>'),
  upscale: svg('<rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M3 9V5a2 2 0 0 1 2-2h4M15 3h4a2 2 0 0 1 2 2v4M21 15v4a2 2 0 0 1-2 2h-4"/><path d="m14 10 4-4M14 6h4v4"/>'),
  removeBg: svg('<circle cx="12" cy="8" r="3.5"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/><path d="M3 3h2M9 3h2M15 3h2M21 3v2M21 9v2M3 7v2M3 13v2" opacity=".6"/>'),
  watermark: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 15c1.5-3 3-3 5 0s3.5 3 5 0" opacity=".7"/><path d="M8 9h8"/>'),
  meme: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h10M8 17h8"/><circle cx="9.5" cy="12" r=".6" fill="currentColor"/><circle cx="14.5" cy="12" r=".6" fill="currentColor"/>'),
  rotate: svg('<rect x="7" y="9" width="10" height="12" rx="1.5"/><path d="M5 9a7 7 0 0 1 12-4.9"/><path d="M17 1v3.5h-3.5"/>'),
  htmlToImage: svg('<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13.5 5-3 14"/>'),
  blurFace: svg('<circle cx="12" cy="12" r="8"/><path d="M8 10h.01M16 10h.01" stroke-width="3"/><path d="M9 15.5c2 1.3 4 1.3 6 0"/><path d="M2 7h3M19 7h3M2 17h3M19 17h3" opacity=".55"/>'),
};

/* ---------- loading libraries on demand ---------- */

// Big libraries load only when a tool needs them. A path is relative to the
// site root ('vendor/x.js'); a full https:// address loads from there. Each loads once.
const scripts = new Map();
export function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = /^https:/.test(src) ? src : new URL('../' + src, import.meta.url).href;
      s.onload = resolve;
      s.onerror = () => { scripts.delete(src); reject(new Error('Could not load a part of Image Tools. Check your connection and try again.')); };
      document.head.append(s);
    }));
  }
  return scripts.get(src);
}

/* ---------- busy overlay + toast ---------- */

const busyEl = () => document.getElementById('busy');
export function busy(text) {
  const el = busyEl();
  if (text === false) { el.hidden = true; return; }
  document.getElementById('busy-text').textContent = text || 'Working…';
  el.hidden = false;
}
let toastTimer;
export function toast(msg, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4200);
}
// Lets the overlay paint before a long synchronous step.
export const tick = () => new Promise((r) => setTimeout(r, 0));

/* ---------- files ---------- */

export const isHeic = (f) => /\.(heic|heif)$/i.test(f.name) || /hei[cf]/i.test(f.type);
export const isImage = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|svg|ico|heic|heif)$/i.test(f.name);

export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';
}
export const baseName = (name) => name.replace(/\.[^.]+$/, '');
export const extOf = (name) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

export function pickFiles({ accept = 'image/*', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); }); // closed without picking
    document.body.append(input);
    input.click();
  });
}

export function download(bytes, name, type = 'application/octet-stream') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ---------- dialogs ---------- */

export const STAY = Symbol('stay');
export function modal({ title, body, okText = 'OK', cancelText = 'Cancel', wide = false }) {
  return new Promise((resolve) => {
    const m = { value: () => true };
    const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    m.ok = async () => { const v = await m.value(); if (v !== STAY && wrap.isConnected) close(v); };
    m.cancel = () => close(null);
    const onKey = (e) => e.key === 'Escape' && m.cancel();
    const wrap = h('div', { class: 'modal', onclick: (e) => e.target === wrap && m.cancel(), 'onmodal-close': () => m.cancel() },
      h('div', { class: 'modal__box' + (wide ? ' modal__box--wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', {}, title),
        h('div', { class: 'modal__body' }, body(m)),
        h('div', { class: 'modal__actions' },
          cancelText && h('button', { class: 'btn btn--ghost', onclick: m.cancel }, cancelText),
          h('button', { class: 'btn btn--solid', onclick: m.ok }, okText))));
    document.addEventListener('keydown', onKey);
    document.body.append(wrap);
  });
}

/* ---------- images ---------- */

// Output formats a canvas can be saved as.
export const FORMATS = {
  jpg: { type: 'image/jpeg', ext: 'jpg', label: 'JPG', lossy: true, alpha: false },
  png: { type: 'image/png', ext: 'png', label: 'PNG', lossy: false, alpha: true },
  webp: { type: 'image/webp', ext: 'webp', label: 'WebP', lossy: true, alpha: true },
};
// The format to save an input in when a tool keeps "the same format".
export function sameFormat(file) {
  const e = extOf(file.name), t = file.type;
  if (/png/.test(t) || e === 'png') return 'png';
  if (/webp/.test(t) || e === 'webp') return 'webp';
  return 'jpg';
}

// HEIC (iPhone) photos: Safari opens them itself; other browsers need a
// converter, loaded the first time one is opened.
async function heicToBlob(file) {
  await loadScript('https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
  const res = await window.heic2any({ blob: file, toType: 'image/png' });
  return Array.isArray(res) ? res[0] : res;
}

function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    img.src = url;
  });
}

// Any image the browser can show (EXIF rotation applied), as a canvas.
// maxSide scales big pictures down while drawing. GIFs give their first frame.
export async function readImage(file, { maxSide = 0 } = {}) {
  let got;
  try { got = await loadImg(file); } catch {
    if (!isHeic(file)) throw new Error(`“${file.name}” can’t be read as an image.`);
    busy('Opening the iPhone photo…');
    try { got = await loadImg(await heicToBlob(file)); } catch { throw new Error(`“${file.name}” could not be opened. Try saving it as JPG first.`); }
    finally { busy(false); }
  }
  const { img, url } = got;
  // An SVG without a size reports 0×0; give it a usable size.
  let w = img.naturalWidth || 1024, hh = img.naturalHeight || 1024;
  if (maxSide && Math.max(w, hh) > maxSide) { const k = maxSide / Math.max(w, hh); w = Math.max(1, Math.round(w * k)); hh = Math.max(1, Math.round(hh * k)); }
  const c = canvas(w, hh);
  c.getContext('2d').drawImage(img, 0, 0, w, hh);
  URL.revokeObjectURL(url);
  return c;
}

export function canvas(w, hh) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(hh));
  return c;
}

// Saves a canvas as a format from FORMATS. JPG has no transparency, so
// see-through parts get `background` (white unless told otherwise).
export async function encode(c, fmt = 'jpg', quality = 0.92, background = '#ffffff') {
  const f = FORMATS[fmt] || FORMATS.jpg;
  let src = c;
  if (!f.alpha) {
    src = canvas(c.width, c.height);
    const g = src.getContext('2d');
    g.fillStyle = background;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(c, 0, 0);
  }
  const blob = await new Promise((r) => src.toBlob(r, f.type, f.lossy ? quality : undefined));
  if (!blob) throw new Error('This picture is too large for this device to save.');
  return blob;
}

// A result file for the done page.
export const out = (name, blob) => ({ name, bytes: blob, type: blob.type });
export const rename = (name, ext, tag = '') => `${baseName(name)}${tag ? '-' + tag : ''}.${ext}`;

export function hasAlpha(c) {
  const step = Math.max(1, Math.floor((c.width * c.height) / 40000));
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4 * step) if (d[i] < 250) return true;
  return false;
}

// A preview address for an item's file, made once.
export function thumbUrl(item) {
  item.url ||= URL.createObjectURL(item.file);
  return item.url;
}

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
