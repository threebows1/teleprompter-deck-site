// More tools: mixing and splitting in new ways, page layout (n-up, resize,
// flip, split in half, deskew), clean-up (grayscale, flatten), details
// (header and footer, Bates numbers, bookmarks, document info) and taking
// the pictures or text out of a PDF. Everything runs in the browser.
import {
  h, icon, registerIcons, busy, toast, tick, PDFDocument, StandardFonts, rgb, loadLib, renderPage, baseName, fmtSize,
  parseRanges, pageFrame, boxAnchor, fontCanDraw, textAsPng, hexToRgb, sortable, uid,
} from '../core.js?v=9f6d733';
import { field, segmented, choiceCards, check, debounce, fileRow, fileCard, pageGrid, pdfOut, previewInto, previewPane } from '../ui.js?v=9f6d733';

const L = window.PDFLib;
const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, PDFName, PDFHexString, PDFNumber, PDFArray, PDFDict, PDFRef, PDFNull } = L;

registerIcons({
  alternate: '<rect x="3" y="3" width="8" height="11" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><path d="M7 17v3h3M17 7V4h-3"/>',
  splitSize: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M14 3v5h5v3"/><path d="M15 15h6M15 19h6M18 13v8"/>',
  splitMarks: '<path d="M6 3h12v18l-6-4-6 4z"/><path d="M9 9h6"/>',
  splitText: '<path d="M4 6h16M4 12h7M4 18h16"/><path d="M14 12h6" stroke-dasharray="2 2"/>',
  splitHalf: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 2v20" stroke-dasharray="2.5 2"/>',
  nUp: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.2"/>',
  resize: '<rect x="3" y="7" width="11" height="14" rx="1.5"/><path d="M14 3h7v7M21 3l-7 7"/>',
  flip: '<path d="M12 3v18" stroke-dasharray="2.5 2"/><path d="M9 7 4 17h5z"/><path d="M15 7l5 10h-5z"/>',
  deskew: '<path d="M7 4h10l-2 16H5z"/><path d="M3 21h18"/>',
  grayscale: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/>',
  flatten: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  images: '<rect x="3" y="5" width="14" height="12" rx="2"/><circle cx="8" cy="9.5" r="1.5"/><path d="m3 15 4-4 4 4 2-2 4 4"/><path d="M21 9v10a2 2 0 0 1-2 2H7"/>',
  text: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6M9 9h2"/>',
  headerFooter: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 6.5h8M8 17.5h8"/><path d="M8 11h8M8 13.5h5" opacity=".45"/>',
  bates: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16h2M11 16h6M7 9h10"/>',
  bookmarks: '<path d="M7 3h10v18l-5-3.5L7 21z"/><path d="M10 8h4M10 11.5h4"/>',
});

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const MM = 72 / 25.4;
const SIZES = {
  a3: ['A3', 841.89, 1190.55], a4: ['A4', 595.28, 841.89], a5: ['A5', 419.53, 595.28], b5: ['B5', 498.9, 708.66],
  letter: ['Letter', 612, 792], legal: ['Legal', 612, 1008], tabloid: ['Tabloid', 792, 1224],
};
const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'part';

// Pages chosen in a "1-3, 5" box; empty means every page.
function chosen(text, count) {
  return text.trim() ? [...new Set(parseRanges(text, count))].sort((a, b) => a - b) : [...Array(count).keys()];
}
function pagesInput(label, doc, ctx, onChange, placeholder = `e.g. 1-${doc.pages}`) {
  const err = h('p', { class: 'muted small bad', hidden: true });
  const input = h('input', { class: 'field', placeholder, oninput: (e) => {
    const v = e.target.value;
    let msg = '';
    if (v.trim()) { try { parseRanges(v, doc.pages); } catch (x) { msg = x.message; } }
    err.textContent = msg; err.hidden = !msg;
    ctx.action.disabled = !!msg;
    onChange(v);
  } });
  return h('div', {}, field(label, input), err);
}

/* ---------- drawing whole pages onto other pages ---------- */

// The part of a page a viewer shows (CropBox inside MediaBox), in PDF units.
function userBox(page) {
  const crop = page.getCropBox(), media = page.getMediaBox();
  const x = Math.max(crop.x, media.x), y = Math.max(crop.y, media.y);
  return { x, y, w: Math.max(1, Math.min(crop.x + crop.width, media.x + media.width) - x), h: Math.max(1, Math.min(crop.y + crop.height, media.y + media.height) - y) };
}
const turnOf = (page) => ((page.getRotation().angle % 360) + 360) % 360;

// A rectangle given as the reader sees the page (top-left origin) -> PDF units.
function userRect(f, vx, vy, vw, vh) {
  const pts = [f.map(vx, vy), f.map(vx + vw, vy), f.map(vx, vy + vh), f.map(vx + vw, vy + vh)];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Embeds pages (from any document) into `out`. Each result knows its size as
// the reader sees it (vw × vh), after the page's own turn.
async function embedAll(out, pages, boxes) {
  const bx = pages.map((p, k) => boxes?.[k] || userBox(p));
  const embs = await out.embedPages(pages, bx.map((b) => ({ left: b.x, bottom: b.y, right: b.x + b.w, top: b.y + b.h })));
  return embs.map((emb, k) => {
    const R = turnOf(pages[k]);
    const { w, h: hh } = bx[k];
    return { emb, R, cw: w, ch: hh, vw: R % 180 ? hh : w, vh: R % 180 ? w : hh };
  });
}

// Draws an embedded page upright at (x, y) (bottom-left, PDF units) at scale s,
// optionally mirrored and turned `angle` degrees anticlockwise about its centre.
function place(page, it, x, y, s, o = {}) {
  const { cw, ch, R, vw, vh } = it;
  let [a, b, c, d, e, f] = R === 90 ? [0, -1, 1, 0, 0, cw] : R === 180 ? [-1, 0, 0, -1, cw, ch] : R === 270 ? [0, 1, -1, 0, ch, 0] : [1, 0, 0, 1, 0, 0];
  if (o.flipH) { a = -a; c = -c; e = vw - e; }
  if (o.flipV) { b = -b; d = -d; f = vh - f; }
  if (o.angle) {
    const t = (o.angle * Math.PI) / 180, co = Math.cos(t), si = Math.sin(t), cx = vw / 2, cy = vh / 2;
    const ex = e - cx, fy = f - cy;
    [a, b, c, d, e, f] = [co * a - si * b, si * a + co * b, co * c - si * d, si * c + co * d, co * ex - si * fy + cx, si * ex + co * fy + cy];
  }
  const name = page.node.newXObject('EmbeddedPdfPage', it.emb.ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a * s, b * s, c * s, d * s, e * s + x, f * s + y), drawObject(name), popGraphicsState());
}

// A live preview of the first page of what a tool makes. make() -> PDF bytes.
function resultPreview(make, note) {
  const holder = h('div', { class: 'preview__page' });
  const cap = h('span', {});
  const pane = h('div', { class: 'preview' }, holder, h('div', { class: 'preview__nav' }, cap));
  pane.refresh = debounce(async () => {
    try {
      const bytes = await make();
      if (!bytes) return;
      await previewInto(holder, bytes, Math.min(560, pane.clientWidth || 520));
      cap.textContent = note?.() || 'Preview';
    } catch (err) { console.error(err); }
  }, 220);
  pane.refresh();
  return pane;
}

// Copies the given page indexes of src into a new PDF.
async function copyOut(src, indexes) {
  const out = await PDFDocument.create();
  (await out.copyPages(src, indexes)).forEach((p) => out.addPage(p));
  return out.save();
}

// The text of every page, by pdf.js. Cached on the doc.
async function pageTexts(doc) {
  if (doc.__texts) return doc.__texts;
  const out = [];
  for (let i = 1; i <= doc.pages; i++) {
    const pg = await doc.js.getPage(i);
    const tc = await pg.getTextContent();
    let text = '', lastY = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = it.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > Math.max(2, (it.height || 10) * 0.6) && !text.endsWith('\n')) text += '\n';
      text += it.str;
      if (it.hasEOL) text += '\n';
      lastY = y;
    }
    out.push(text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    pg.cleanup();
  }
  return (doc.__texts = out);
}

// Bookmarks as a flat list: { title, page (0-based), level }.
async function readOutline(doc) {
  const js = doc.js;
  const items = (await js.getOutline()) || [];
  const flat = [];
  const pageOf = async (dest) => {
    try {
      if (typeof dest === 'string') dest = await js.getDestination(dest);
      if (!Array.isArray(dest)) return -1;
      const ref = dest[0];
      if (typeof ref === 'number') return ref;
      if (ref && typeof ref === 'object') return await js.getPageIndex(ref);
    } catch { /* a broken link */ }
    return -1;
  };
  const walk = async (list, level) => {
    for (const it of list) {
      flat.push({ title: (it.title || '').trim() || 'Untitled', page: await pageOf(it.dest), level });
      if (it.items?.length) await walk(it.items, level + 1);
    }
  };
  await walk(items, 0);
  return flat;
}

// Text drawn in a standard font when it can be, else as a picture of the text.
async function textMark(lib, text, size, color, fonts) {
  const font = fonts.font ||= await lib.embedFont(StandardFonts.Helvetica);
  if (fontCanDraw(font, text)) return { font, w: font.widthOfTextAtSize(text, size), h: font.heightAtSize(size, { descender: false }) };
  const png = await textAsPng(text, { size, color });
  return { img: await lib.embedPng(png.bytes), w: png.width, h: png.height };
}
// Draws a mark with its box centred at (cx, cy) in view space.
function drawMark(page, m, cx, cy, size, color) {
  const f = pageFrame(page);
  const a = boxAnchor(f, cx, cy, m.w, m.h, 0);
  if (m.font) page.drawText(m.text, { x: a.x, y: a.y, size, font: m.font, color: hexToRgb(color), rotate: a.rotate });
  else page.drawImage(m.img, { x: a.x, y: a.y, width: m.w, height: m.h, rotate: a.rotate });
}

/* ---------- ALTERNATE & MIX ---------- */

const alternate = {
  id: 'alternate-mix', keywords: 'interleave odd even double sided duplex scan collate shuffle combine', title: 'Alternate & mix', icon: 'alternate', color: '#0ea5e9', cat: 'organize', multiple: true, action: 'Mix pages',
  desc: 'Take pages from two or more PDFs in turn: one from each, then the next.',
  long: 'Mix the pages of several PDFs, one from each file in turn. Made for paper scanned in two passes: fronts in one file, backs in another.',
  setup(ctx) {
    const s = ctx.state = { back: new Set(), every: 1 };
    const list = h('div', { class: 'cards' });
    const order = h('p', { class: 'muted small x-order' });
    const draw = () => {
      list.replaceChildren(...ctx.items.map((d, k) => {
        d.uid ||= uid();
        const card = fileCard(d, [
          h('button', { class: 'iconbtn card__x', 'aria-label': `Remove ${d.name}`, onclick: () => { ctx.items.splice(ctx.items.indexOf(d), 1); draw(); } }, icon('x')),
          h('span', { class: 'grip', title: 'Drag to reorder' }, icon('grip')),
          h('span', { class: 'x-letter' }, String.fromCharCode(65 + (k % 26))),
          h('div', { class: 'x-card-opt' }, check('Back to front', s.back.has(d.uid), (v) => { v ? s.back.add(d.uid) : s.back.delete(d.uid); hint(); })),
        ]);
        card.dataset.id = d.uid;
        return card;
      }), h('button', { class: 'card card--add', onclick: async () => { ctx.items.push(...(await ctx.addMore())); draw(); } }, icon('plus'), 'Add PDF'));
      ctx.action.disabled = ctx.items.length < 2;
      hint();
    };
    const hint = () => {
      if (ctx.items.length < 2) { order.textContent = 'Add at least one more PDF.'; return; }
      const seq = mixOrder(ctx.items, s).slice(0, 10).map(([k, i]) => String.fromCharCode(65 + (k % 26)) + (i + 1));
      const total = ctx.items.reduce((n, d) => n + d.pages, 0);
      order.textContent = `New order: ${seq.join(', ')}${total > 10 ? ', …' : ''} (${total} pages)`;
    };
    sortable(list, (ids) => { ctx.items.sort((a, b) => ids.indexOf(a.uid) - ids.indexOf(b.uid)); draw(); });
    ctx.onDropMore = (more) => { ctx.items.push(...more); draw(); };
    ctx.main.append(list);
    ctx.side.append(
      h('p', {}, 'Pages are taken from the files left to right, in turn. Drag a card to change which file goes first.'),
      field('Pages taken at a time', segmented([[1, '1'], [2, '2'], [3, '3']], s.every, (v) => { s.every = v; hint(); })),
      h('p', { class: 'muted small' }, 'Tick “Back to front” on a file of back sides scanned in reverse, so its last page is used first.'),
      order);
    draw();
  },
  async run(ctx) {
    const s = ctx.state;
    const libs = [];
    for (const d of ctx.items) libs.push(await loadLib(d));
    const out = await PDFDocument.create();
    const seq = mixOrder(ctx.items, s);
    for (const [n, [k, i]] of seq.entries()) {
      if (n % 20 === 0) { busy(`Mixing page ${n + 1} of ${seq.length}…`); await tick(); }
      const [pg] = await out.copyPages(libs[k], [i]);
      out.addPage(pg);
    }
    return { files: [pdfOut('mixed.pdf', await out.save())], title: 'Your pages are mixed', note: `${plural(seq.length, 'page')} from ${ctx.items.length} files.` };
  },
};

// [[fileIndex, pageIndex], ...] in the mixed order.
function mixOrder(items, s) {
  const queues = items.map((d) => {
    const q = [...Array(d.pages).keys()];
    return s.back.has(d.uid) ? q.reverse() : q;
  });
  const out = [];
  while (queues.some((q) => q.length)) {
    queues.forEach((q, k) => { for (let n = 0; n < s.every && q.length; n++) out.push([k, q.shift()]); });
  }
  return out;
}

/* ---------- SPLIT BY SIZE ---------- */

const splitSize = {
  id: 'split-size', keywords: 'email attachment limit mb smaller parts chunks', title: 'Split by size', icon: 'splitSize', color: '#db2777', cat: 'organize', action: 'Split PDF', busyText: 'Splitting…',
  desc: 'Cut a big PDF into files under a size you choose, such as 10 MB for email.',
  long: 'Cut a large PDF into parts that each stay under a size you choose, so they fit an email or an upload form. Pages stay in order.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { mb: 5 };
    const msg = h('p', { class: 'muted small' });
    const input = h('input', { class: 'field', type: 'number', min: 0.1, step: 0.1, value: s.mb, oninput: (e) => { s.mb = +e.target.value; seg.set(null); up(); } });
    const seg = segmented([[1, '1 MB'], [2, '2 MB'], [5, '5 MB'], [10, '10 MB'], [20, '20 MB']], s.mb, (v) => { s.mb = v; input.value = v; up(); });
    const up = () => {
      const ok = s.mb > 0.05;
      ctx.action.disabled = !ok;
      msg.textContent = !ok ? 'Type a size bigger than 0.' : doc.size <= s.mb * 1048576
        ? `This file is ${fmtSize(doc.size)}, already under ${s.mb} MB. Splitting will give one file.`
        : `This file is ${fmtSize(doc.size)}: expect about ${Math.ceil(doc.size / (s.mb * 1048576))} parts or a few more.`;
    };
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)));
    ctx.side.append(field('Largest size for each file', seg), field('Or type a size in MB', input), msg);
    up();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const limit = ctx.state.mb * 1048576;
    const src = await loadLib(doc);
    const n = src.getPageCount();
    const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
    const files = [];
    let big = 0;
    const part = (a, b, bytes) => files.push(pdfOut(`${baseName(doc.name)}-part-${files.length + 1}-pages-${a + 1}${b > a ? '-' + (b + 1) : ''}.pdf`, bytes));
    for (let start = 0; start < n;) {
      busy(`Making part ${files.length + 1}… (page ${start + 1} of ${n})`);
      await tick();
      let lo = start, loBytes = await copyOut(src, [start]);
      if (loBytes.length > limit) { big++; part(start, start, loBytes); start++; continue; }
      // Grow the part while it fits, doubling, then narrow down on the last page that fits.
      let step = 1, hi = null;
      while (lo < n - 1) {
        const end = Math.min(n - 1, lo + step);
        const bytes = await copyOut(src, range(start, end));
        if (bytes.length <= limit) { lo = end; loBytes = bytes; step *= 2; } else { hi = end; break; }
      }
      while (hi !== null && hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        const bytes = await copyOut(src, range(start, mid));
        if (bytes.length <= limit) { lo = mid; loBytes = bytes; } else hi = mid;
      }
      part(start, lo, loBytes);
      start = lo + 1;
    }
    return {
      files, zipName: `${baseName(doc.name)}-parts.zip`, title: files.length > 1 ? `Split into ${files.length} files` : 'Your PDF is ready',
      note: big ? `${plural(big, 'page')} ${big === 1 ? 'is' : 'are'} bigger than ${ctx.state.mb} MB on ${big === 1 ? 'its' : 'their'} own, so ${big === 1 ? 'it has' : 'they have'} a file each. Compress PDF can make them smaller.` : `Every file is under ${ctx.state.mb} MB.`,
    };
  },
};

/* ---------- SPLIT BY BOOKMARKS ---------- */

const splitMarks = {
  id: 'split-bookmarks', keywords: 'chapters outline sections table of contents', title: 'Split by bookmarks', icon: 'splitMarks', color: '#be185d', cat: 'organize', action: 'Split PDF', busyText: 'Splitting…',
  desc: 'One file per chapter, using the bookmarks in the PDF.',
  long: 'Cut a PDF into one file per chapter or section, using its bookmarks. Each file is named after its bookmark.',
  async setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { level: 0, marks: [] };
    const list = h('ol', { class: 'x-parts' });
    const msg = h('p', { class: 'muted small' });
    const levelField = h('div', {});
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)), list);
    ctx.side.append(levelField, msg);
    ctx.action.disabled = true;
    try { s.marks = (await readOutline(doc)).filter((m) => m.page >= 0); } catch (err) { console.warn(err); }
    const depth = Math.max(0, ...s.marks.map((m) => m.level));
    const draw = () => {
      s.parts = marksToParts(s.marks, s.level, doc.pages);
      list.replaceChildren(...s.parts.map((p) => h('li', {}, h('strong', {}, p.title), h('span', { class: 'muted' }, p.a === p.b ? ` page ${p.a + 1}` : ` pages ${p.a + 1}–${p.b + 1}`))));
      ctx.action.disabled = s.parts.length < 2;
      msg.textContent = !s.marks.length ? 'This PDF has no bookmarks. Split PDF or Split by text can cut it instead.'
        : s.parts.length < 2 ? 'The bookmarks all point to the same place, so there is nothing to split.' : `${plural(s.parts.length, 'file')} will be made.`;
    };
    if (depth > 0) levelField.append(field('Split at', segmented([[0, 'Chapters'], ...Array.from({ length: Math.min(depth, 2) }, (_, k) => [k + 1, k ? 'Sub-sub-sections' : 'Sections'])], s.level, (v) => { s.level = v; draw(); })));
    draw();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const src = await loadLib(doc);
    const files = [];
    for (const [k, p] of ctx.state.parts.entries()) {
      busy(`Making file ${k + 1} of ${ctx.state.parts.length}…`);
      await tick();
      files.push(pdfOut(`${String(k + 1).padStart(2, '0')} ${safeName(p.title)}.pdf`, await copyOut(src, Array.from({ length: p.b - p.a + 1 }, (_, j) => p.a + j))));
    }
    return { files, zipName: `${baseName(doc.name)}-chapters.zip`, title: `Split into ${files.length} files` };
  },
};

// Bookmarks at or above `level` start a new part; pages before the first one are a part of their own.
function marksToParts(marks, level, pages) {
  const starts = [];
  for (const m of marks) if (m.level <= level && !starts.some((x) => x.page === m.page)) starts.push(m);
  starts.sort((a, b) => a.page - b.page);
  if (starts.length && starts[0].page > 0) starts.unshift({ title: 'Start', page: 0 });
  return starts.map((m, k) => ({ title: m.title, a: m.page, b: k + 1 < starts.length ? starts[k + 1].page - 1 : pages - 1 }));
}

/* ---------- SPLIT BY TEXT ---------- */

const splitText = {
  id: 'split-text', keywords: 'word phrase find invoice statement each new file where', title: 'Split by text', icon: 'splitText', color: '#e11d48', cat: 'organize', action: 'Split PDF', wide: true, busyText: 'Splitting…',
  desc: 'Start a new file on every page that has a word, such as “Invoice”.',
  long: 'Start a new file on every page where a word or phrase appears, such as “Invoice number” or “Dear”. Good for a long run of letters or invoices.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { text: '', matchCase: false, where: 'before', hits: [] };
    const grid = pageGrid(doc, (cell) => cell.append(h('span', { class: 'pg__tick' }, icon('check'))));
    grid.classList.add('pickable', 'x-hits');
    const msg = h('p', { class: 'muted small' });
    const find = debounce(async () => {
      const q = s.text.replace(/\s+/g, ' ').trim();
      if (!q) { s.hits = []; return paint(); }
      msg.textContent = 'Looking…';
      const texts = await pageTexts(doc);
      const norm = (t) => (s.matchCase ? t : t.toLowerCase()).replace(/\s+/g, ' ');
      const needle = norm(q);
      s.hits = texts.map((t, i) => (norm(t).includes(needle) ? i : -1)).filter((i) => i >= 0);
      paint();
    }, 300);
    const paint = () => {
      grid.querySelectorAll('.pg').forEach((c) => c.classList.toggle('on', s.hits.includes(+c.dataset.i)));
      s.groups = textGroups(s.hits, s.where, doc.pages);
      ctx.action.disabled = s.groups.length < 2;
      msg.classList.toggle('bad', !!s.text.trim() && !s.hits.length);
      msg.textContent = !s.text.trim() ? 'Type the word or phrase that marks a new part.'
        : !s.hits.length ? 'Not found on any page. If the PDF is a scan, run OCR on it first.'
          : `Found on ${plural(s.hits.length, 'page')}: ${s.groups.length} files.`;
    };
    ctx.main.append(grid);
    ctx.side.append(
      fileRow(doc),
      field('Word or phrase', h('input', { class: 'field', placeholder: 'e.g. Invoice number', oninput: (e) => { s.text = e.target.value; find(); } })),
      check('Match capital letters', s.matchCase, (v) => { s.matchCase = v; find(); }),
      field('A new file starts', segmented([['before', 'On that page'], ['after', 'After that page']], s.where, (v) => { s.where = v; paint(); })),
      msg);
    paint();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const src = await loadLib(doc);
    const files = [];
    for (const [k, g] of ctx.state.groups.entries()) {
      busy(`Making file ${k + 1} of ${ctx.state.groups.length}…`);
      await tick();
      files.push(pdfOut(`${baseName(doc.name)}-${k + 1}-pages-${g[0] + 1}${g.length > 1 ? '-' + (g[g.length - 1] + 1) : ''}.pdf`, await copyOut(src, g)));
    }
    return { files, zipName: `${baseName(doc.name)}-split.zip`, title: `Split into ${files.length} files` };
  },
};

function textGroups(hits, where, pages) {
  const cuts = new Set(hits.map((i) => (where === 'before' ? i : i + 1)).filter((i) => i > 0 && i < pages));
  const groups = [];
  let cur = [];
  for (let i = 0; i < pages; i++) {
    if (cuts.has(i) && cur.length) { groups.push(cur); cur = []; }
    cur.push(i);
  }
  if (cur.length) groups.push(cur);
  return hits.length ? groups : [];
}

/* ---------- SPLIT IN HALF ---------- */

const splitHalf = {
  id: 'split-half', keywords: 'down the middle two page spread scanned book booklet a3 to a4 cut', title: 'Split pages in half', icon: 'splitHalf', color: '#c026d3', cat: 'organize', action: 'Split pages', wide: true, busyText: 'Splitting…',
  desc: 'Cut scanned two-page spreads into single pages.',
  long: 'Cut every page down the middle into two pages: for books scanned two pages at a time, or A3 sheets that hold two A4 pages.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { cut: 'v', rtl: false, keepFirst: false, keepLast: false };
    const grid = pageGrid(doc);
    grid.classList.add('x-cut');
    const paint = () => {
      grid.classList.toggle('x-cut--h', s.cut === 'h');
      grid.querySelectorAll('.pg').forEach((c) => {
        const i = +c.dataset.i;
        c.classList.toggle('x-whole', (s.keepFirst && i === 0) || (s.keepLast && i === doc.pages - 1));
      });
      const n = doc.pages * 2 - (s.keepFirst ? 1 : 0) - (s.keepLast && doc.pages > 1 ? 1 : 0);
      info.textContent = `${plural(doc.pages, 'page')} become ${plural(n, 'page')}.`;
    };
    const info = h('p', { class: 'muted small' });
    ctx.main.append(grid);
    ctx.side.append(
      fileRow(doc),
      field('Cut', segmented([['v', 'Left | right'], ['h', 'Top / bottom']], s.cut, (v) => { s.cut = v; rtlBox.hidden = v !== 'v'; paint(); })),
      h('div', {}, check('Keep the first page whole (a cover)', s.keepFirst, (v) => { s.keepFirst = v; paint(); })),
      h('div', {}, check('Keep the last page whole', s.keepLast, (v) => { s.keepLast = v; paint(); })),
      info);
    const rtlBox = h('div', {}, check('Right half first (Arabic, Urdu or Hebrew books)', s.rtl, (v) => (s.rtl = v)));
    ctx.side.insertBefore(rtlBox, info);
    paint();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const src = await loadLib(doc);
    const out = await PDFDocument.create();
    const n = src.getPageCount();
    for (let i = 0; i < n; i++) {
      if (i % 10 === 0) { busy(`Cutting page ${i + 1} of ${n}…`); await tick(); }
      const page = src.getPage(i);
      if ((s.keepFirst && i === 0) || (s.keepLast && i === n - 1 && n > 1)) { const [pg] = await out.copyPages(src, [i]); out.addPage(pg); continue; }
      const f = pageFrame(page);
      const halves = s.cut === 'v'
        ? [userRect(f, 0, 0, f.W / 2, f.H), userRect(f, f.W / 2, 0, f.W / 2, f.H)]
        : [userRect(f, 0, 0, f.W, f.H / 2), userRect(f, 0, f.H / 2, f.W, f.H / 2)];
      if (s.cut === 'v' && s.rtl) halves.reverse();
      for (const it of await embedAll(out, [page, page], halves)) {
        const pg = out.addPage([it.vw, it.vh]);
        place(pg, it, 0, 0, 1);
      }
    }
    return { files: [pdfOut(`${baseName(doc.name)}-halves.pdf`, await out.save())], title: 'Your pages are cut in half', note: `${plural(out.getPageCount(), 'page')}.` };
  },
};

/* ---------- N-UP ---------- */

const nUp = {
  id: 'n-up', keywords: 'pages per sheet multiple handout print save paper 2 4 booklet', title: 'Pages per sheet', icon: 'nUp', color: '#7c3aed', cat: 'organize', action: 'Make PDF', wide: true, busyText: 'Arranging pages…',
  desc: 'Put 2, 4, 6 or 9 pages on each sheet, to print with less paper.',
  long: 'Fit several pages on one sheet (2, 4, 6 or 9), side by side. Handy for handouts and printing with less paper.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { per: 2, sheet: 'a4', order: 'across', border: false, margin: 18 };
    let src = null;
    const preview = resultPreview(async () => {
      src ||= await loadLib(doc);
      return (await makeNup(src, s, 1)).save();
    }, () => `First sheet · ${Math.ceil(doc.pages / s.per)} sheets in all`);
    const up = () => preview.refresh();
    ctx.main.append(preview);
    ctx.side.append(
      fileRow(doc),
      field('Pages on each sheet', segmented([[2, '2'], [4, '4'], [6, '6'], [9, '9']], s.per, (v) => { s.per = v; up(); })),
      field('Sheet size', h('select', { class: 'field', onchange: (e) => { s.sheet = e.target.value; up(); } },
        h('option', { value: 'a4', selected: true }, 'A4'), h('option', { value: 'a3' }, 'A3'), h('option', { value: 'letter' }, 'Letter'), h('option', { value: 'legal' }, 'Legal'), h('option', { value: 'same' }, 'Same as the pages'))),
      field('Order', segmented([['across', 'Across, then down'], ['down', 'Down, then across']], s.order, (v) => { s.order = v; up(); })),
      field('Space around', segmented([[0, 'None'], [18, 'Small'], [36, 'Big']], s.margin, (v) => { s.margin = v; up(); })),
      check('Draw a line around each page', s.border, (v) => { s.border = v; up(); }));
  },
  async run(ctx) {
    const src = await loadLib(ctx.items[0]);
    const out = await makeNup(src, ctx.state);
    return { files: [pdfOut(`${baseName(ctx.items[0].name)}-${ctx.state.per}-up.pdf`, await out.save())], title: 'Your sheets are ready', note: `${plural(out.getPageCount(), 'sheet')}, ${ctx.state.per} pages on each.` };
  },
};

async function makeNup(src, s, sheets = Infinity) {
  const out = await PDFDocument.create();
  const n = src.getPageCount();
  const first = src.getPage(0);
  const fw = turnOf(first) % 180 ? userBox(first).h : userBox(first).w, fh = turnOf(first) % 180 ? userBox(first).w : userBox(first).h;
  let [W, H] = s.sheet === 'same' ? [fw, fh] : SIZES[s.sheet].slice(1);
  const grids = { 2: [[2, 1], [1, 2]], 4: [[2, 2]], 6: [[3, 2], [2, 3]], 9: [[3, 3]] }[s.per];
  // The sheet turn and grid that show the pages biggest.
  let best = null;
  for (const [sw, sh] of [[W, H], [H, W]]) for (const [cols, rows] of grids) {
    const k = Math.min((sw - 2 * s.margin) / cols / fw, (sh - 2 * s.margin) / rows / fh);
    if (!best || k > best.k + 1e-6) best = { k, sw, sh, cols, rows };
  }
  ({ sw: W, sh: H } = best);
  const { cols, rows } = best;
  const gap = s.margin ? s.margin / 2 : 0;
  const cw = (W - 2 * s.margin - gap * (cols - 1)) / cols, ch = (H - 2 * s.margin - gap * (rows - 1)) / rows;
  for (let at = 0, made = 0; at < n && made < sheets; at += s.per, made++) {
    if (made % 5 === 0 && sheets === Infinity) { busy(`Arranging sheet ${made + 1} of ${Math.ceil(n / s.per)}…`); await tick(); }
    const pages = [];
    for (let k = at; k < Math.min(n, at + s.per); k++) pages.push(src.getPage(k));
    const items = await embedAll(out, pages);
    const sheet = out.addPage([W, H]);
    items.forEach((it, k) => {
      const col = s.order === 'across' ? k % cols : Math.floor(k / rows);
      const row = s.order === 'across' ? Math.floor(k / cols) : k % rows;
      const sc = Math.min(cw / it.vw, ch / it.vh);
      const x = s.margin + col * (cw + gap) + (cw - it.vw * sc) / 2;
      const y = H - s.margin - (row + 1) * ch - row * gap + (ch - it.vh * sc) / 2;
      place(sheet, it, x, y, sc);
      if (s.border) sheet.drawRectangle({ x, y, width: it.vw * sc, height: it.vh * sc, borderColor: rgb(0.55, 0.57, 0.62), borderWidth: 0.6 });
    });
  }
  return out;
}

/* ---------- RESIZE ---------- */

const resize = {
  id: 'resize', keywords: 'page size a4 letter scale margins paper format change dimension', title: 'Resize pages', icon: 'resize', color: '#2563eb', cat: 'edit', action: 'Resize PDF', wide: true, busyText: 'Resizing…',
  desc: 'Change the page size (A4, Letter…) or add margins around the pages.',
  long: 'Fit every page onto a new paper size such as A4 or Letter, or add white margins around the pages. The content keeps its shape.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { mode: 'size', size: 'a4', turn: 'match', margin: 0, add: 10, w: 210, h: 297 };
    let src = null;
    const preview = resultPreview(async () => {
      src ||= await loadLib(doc);
      return (await makeResized(src, s, [0])).save();
    }, () => { const p = s.page; return p ? `Page 1: ${Math.round(p[0] / MM)} × ${Math.round(p[1] / MM)} mm` : ''; });
    const up = () => preview.refresh();
    const custom = h('div', { class: 'row2', hidden: true },
      field('Width (mm)', h('input', { class: 'field', type: 'number', min: 20, value: s.w, oninput: (e) => { s.w = Math.max(20, +e.target.value || 20); up(); } })),
      field('Height (mm)', h('input', { class: 'field', type: 'number', min: 20, value: s.h, oninput: (e) => { s.h = Math.max(20, +e.target.value || 20); up(); } })));
    const sizeOpts = h('div', {},
      field('New size', h('select', { class: 'field', onchange: (e) => { s.size = e.target.value; custom.hidden = s.size !== 'custom'; up(); } },
        Object.entries(SIZES).map(([k, v]) => h('option', { value: k, selected: k === s.size }, `${v[0]} (${Math.round(v[1] / MM)} × ${Math.round(v[2] / MM)} mm)`)),
        h('option', { value: 'custom' }, 'Custom size…'))),
      custom,
      field('Turn', segmented([['match', 'Like each page'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], s.turn, (v) => { s.turn = v; up(); })),
      field('White margin', segmented([[0, 'None'], [10, '10 mm'], [20, '20 mm']], s.margin, (v) => { s.margin = v; up(); })));
    const addOpts = h('div', { hidden: true },
      field('Margin to add on each side', segmented([[5, '5 mm'], [10, '10 mm'], [20, '20 mm'], [30, '30 mm']], s.add, (v) => { s.add = v; up(); })));
    ctx.main.append(preview);
    ctx.side.append(
      fileRow(doc),
      choiceCards([['size', 'New page size', 'Fit the pages onto A4, Letter or another size'], ['margin', 'Add margins', 'Keep the pages as they are, with white space around']], s.mode, (v) => { s.mode = v; sizeOpts.hidden = v !== 'size'; addOpts.hidden = v !== 'margin'; up(); }),
      sizeOpts, addOpts,
      h('p', { class: 'muted small' }, 'Links and form fields are not kept on resized pages.'));
  },
  async run(ctx) {
    const src = await loadLib(ctx.items[0]);
    const out = await makeResized(src, ctx.state);
    return { files: [pdfOut(`${baseName(ctx.items[0].name)}-resized.pdf`, await out.save())], title: 'Your pages are resized' };
  },
};

async function makeResized(src, s, only) {
  const out = await PDFDocument.create();
  const idx = only || src.getPageIndices();
  for (const [n, i] of idx.entries()) {
    if (n % 10 === 0 && !only) { busy(`Resizing page ${n + 1} of ${idx.length}…`); await tick(); }
    const [it] = await embedAll(out, [src.getPage(i)]);
    let W, H, m, sc;
    if (s.mode === 'margin') {
      m = s.add * MM; W = it.vw + 2 * m; H = it.vh + 2 * m; sc = 1;
    } else {
      [W, H] = s.size === 'custom' ? [s.w * MM, s.h * MM] : SIZES[s.size].slice(1);
      const land = s.turn === 'landscape' || (s.turn === 'match' && it.vw > it.vh);
      if (land !== W > H) [W, H] = [H, W];
      m = s.margin * MM;
      sc = Math.min((W - 2 * m) / it.vw, (H - 2 * m) / it.vh);
    }
    const pg = out.addPage([W, H]);
    place(pg, it, (W - it.vw * sc) / 2, (H - it.vh * sc) / 2, sc);
    if (!n) s.page = [W, H];
  }
  return out;
}

/* ---------- FLIP ---------- */

const flip = {
  id: 'flip', keywords: 'mirror reverse horizontal vertical upside', title: 'Flip PDF', icon: 'flip', color: '#0d9488', cat: 'edit', action: 'Flip PDF', wide: true, busyText: 'Flipping…',
  desc: 'Mirror pages left to right, or top to bottom.',
  long: 'Mirror the pages of a PDF left to right or top to bottom: for iron-on transfers, or scans that came out mirrored.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { dir: 'h', pages: '' };
    let src = null;
    const preview = resultPreview(async () => {
      src ||= await loadLib(doc);
      let first = 0;
      try { first = chosen(s.pages, doc.pages)[0] ?? 0; } catch { /* shown by the box */ }
      return (await makeFlipped(src, s, [first], new Set([first]))).save();
    }, () => 'Preview of the first flipped page');
    ctx.main.append(preview);
    ctx.side.append(
      fileRow(doc),
      field('Flip', segmented([['h', 'Left ↔ right'], ['v', 'Top ↕ bottom'], ['both', 'Both']], s.dir, (v) => { s.dir = v; preview.refresh(); })),
      pagesInput('Pages to flip (empty = all)', doc, ctx, (v) => { s.pages = v; preview.refresh(); }));
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const src = await loadLib(doc);
    const out = await makeFlipped(src, ctx.state, src.getPageIndices(), new Set(chosen(ctx.state.pages, doc.pages)));
    return { files: [pdfOut(`${baseName(doc.name)}-flipped.pdf`, await out.save())], title: 'Your PDF is flipped' };
  },
};

async function makeFlipped(src, s, idx, pick) {
  const out = await PDFDocument.create();
  for (const i of idx) {
    if (!pick.has(i)) { const [pg] = await out.copyPages(src, [i]); out.addPage(pg); continue; }
    const [it] = await embedAll(out, [src.getPage(i)]);
    const pg = out.addPage([it.vw, it.vh]);
    place(pg, it, 0, 0, 1, { flipH: s.dir !== 'v', flipV: s.dir !== 'h' });
  }
  return out;
}

/* ---------- DESKEW ---------- */

// How far the lines of text on a page lean, in degrees anticlockwise (as seen),
// found by trying angles and keeping the one whose rows of ink are sharpest.
export async function skewOf(js, index) {
  const c = await renderPage(js, index, 0, { lazy: false, scale: 1000 / (await js.getPage(index + 1)).getViewport({ scale: 1 }).width });
  const { width: w, height: hh } = c;
  const data = c.getContext('2d').getImageData(0, 0, w, hh).data;
  const xs = [], ys = [];
  const step = Math.max(1, Math.round(Math.sqrt((w * hh) / 400000)));
  for (let y = 0; y < hh; y += step) for (let x = 0; x < w; x += step) {
    const o = (y * w + x) * 4;
    if (data[o] * 0.3 + data[o + 1] * 0.59 + data[o + 2] * 0.11 < 110) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 200) return 0;
  const bins = new Float64Array(hh * 2 + 8);
  const score = (deg) => {
    const t = Math.tan((deg * Math.PI) / 180);
    bins.fill(0);
    const off = hh * 0.5 + 4;
    const top = bins.length - 1;
    for (let k = 0; k < xs.length; k++) bins[Math.min(top, Math.max(0, Math.round(ys[k] + xs[k] * t + off) >> 1))]++;
    let sum = 0;
    for (let k = 1; k < bins.length; k++) { const d = bins[k] - bins[k - 1]; sum += d * d; }
    return sum;
  };
  let best = 0, top = -1;
  for (let a = -8; a <= 8.001; a += 0.25) { const v = score(a); if (v > top) { top = v; best = a; } }
  const c0 = best;
  for (let a = c0 - 0.25; a <= c0 + 0.25001; a += 0.05) { const v = score(a); if (v > top) { top = v; best = a; } }
  return Math.round(best * 100) / 100;
}

const deskew = {
  id: 'deskew', keywords: 'straighten crooked tilted scan skew align', title: 'Straighten scans', icon: 'deskew', color: '#0891b2', cat: 'optimize', action: 'Straighten pages', wide: true, busyText: 'Straightening…',
  desc: 'Find pages that were scanned crooked and turn them straight.',
  long: 'Finds scanned pages that lean a little and turns them straight, so lines of text run level.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { angles: [], min: 0.3, done: false };
    const grid = pageGrid(doc, (cell) => cell.append(h('span', { class: 'x-badge' }, '…')));
    const msg = h('p', { class: 'muted small' }, 'Checking each page…');
    const paint = () => {
      let n = 0;
      grid.querySelectorAll('.pg').forEach((c) => {
        const a = s.angles[+c.dataset.i];
        const fix = a != null && Math.abs(a) >= s.min;
        if (fix) n++;
        c.classList.toggle('x-tilted', fix);
        c.querySelector('.x-badge').textContent = a == null ? '…' : fix ? `${Math.abs(a).toFixed(1)}° ${a > 0 ? '↺' : '↻'}` : 'Straight';
      });
      if (s.done) msg.textContent = n ? `${plural(n, 'page')} will be turned straight.` : 'Every page is already straight.';
      ctx.action.disabled = !s.done || !n;
    };
    ctx.main.append(grid);
    ctx.side.append(fileRow(doc),
      field('Straighten pages that lean more than', segmented([[0.2, '0.2°'], [0.3, '0.3°'], [0.5, '0.5°'], [1, '1°']], s.min, (v) => { s.min = v; paint(); })),
      msg);
    ctx.action.disabled = true;
    (async () => {
      for (let i = 0; i < doc.pages && grid.isConnected; i++) {
        try { s.angles[i] = await skewOf(doc.js, i); } catch (err) { console.warn(err); s.angles[i] = 0; }
        paint();
      }
      s.done = true;
      paint();
    })();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const src = await loadLib(doc);
    const out = await PDFDocument.create();
    for (let i = 0; i < src.getPageCount(); i++) {
      const a = s.angles[i] || 0;
      if (Math.abs(a) < s.min) { const [pg] = await out.copyPages(src, [i]); out.addPage(pg); continue; }
      const [it] = await embedAll(out, [src.getPage(i)]);
      const pg = out.addPage([it.vw, it.vh]);
      pg.drawRectangle({ x: 0, y: 0, width: it.vw, height: it.vh, color: rgb(1, 1, 1) });
      place(pg, it, 0, 0, 1, { angle: -a });
    }
    return { files: [pdfOut(`${baseName(doc.name)}-straight.pdf`, await out.save())], title: 'Your pages are straight' };
  },
};

/* ---------- GRAYSCALE ---------- */

const grayscale = {
  id: 'grayscale', keywords: 'black and white grey gray colour color remove print toner monochrome', title: 'Grayscale PDF', icon: 'grayscale', color: '#525252', cat: 'optimize', action: 'Make it grey', busyText: 'Making it grey…',
  desc: 'Turn a colour PDF black and white, for printing.',
  long: 'Turn every page of a colour PDF into shades of grey, ready for black-and-white printing.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { how: 'keep', dpi: 150 };
    const dpi = field('Picture quality', segmented([[100, 'Smaller'], [150, 'Good'], [220, 'Sharp']], s.dpi, (v) => (s.dpi = v)));
    dpi.hidden = true;
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)));
    ctx.side.append(
      choiceCards([['keep', 'Keep text as text', 'Fast, small and the text stays sharp and searchable'], ['image', 'Grey pictures of the pages', 'Grey everywhere, even in old viewers; text can no longer be selected']], s.how, (v) => { s.how = v; dpi.hidden = v !== 'image'; }),
      dpi);
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    let out;
    if (s.how === 'keep') {
      out = await loadLib(doc);
      // A grey layer in "saturation" blend mode takes all the colour out of what is under it.
      const gs = out.context.register(out.context.obj({ Type: 'ExtGState', BM: 'Saturation', ca: 1, CA: 1 }));
      for (const page of out.getPages()) {
        const m = page.getMediaBox();
        // White paper under the page first: on an empty (see-through) background the blend would leave grey.
        const paper = out.context.register(out.context.stream(`q 1 g ${m.x} ${m.y} ${m.width} ${m.height} re f Q\n`));
        page.node.normalize();
        page.node.Contents().insert(0, paper);
        const name = page.node.newExtGState('GSgrey', gs);
        page.pushOperators(pushGraphicsState(), L.setGraphicsState(name), L.setFillingGrayscaleColor(0.5), L.rectangle(m.x, m.y, m.width, m.height), L.fill(), popGraphicsState());
      }
    } else {
      out = await PDFDocument.create();
      for (let i = 0; i < doc.pages; i++) {
        busy(`Page ${i + 1} of ${doc.pages}…`);
        await tick();
        const c = await renderPage(doc.js, i, 0, { lazy: false, scale: s.dpi / 72 });
        const g = c.getContext('2d');
        const id = g.getImageData(0, 0, c.width, c.height);
        const d = id.data;
        for (let k = 0; k < d.length; k += 4) { const v = d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114; d[k] = d[k + 1] = d[k + 2] = v; }
        g.putImageData(id, 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
        const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const W = (c.width * 72) / s.dpi, H = (c.height * 72) / s.dpi;
        out.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
      }
    }
    return { files: [pdfOut(`${baseName(doc.name)}-grey.pdf`, await out.save())], title: 'Your PDF is black and white' };
  },
};

/* ---------- FLATTEN ---------- */

const flatten = {
  id: 'flatten', keywords: 'form fields annotations comments lock merge layers stamps', title: 'Flatten PDF', icon: 'flatten', color: '#4b5563', cat: 'optimize', action: 'Flatten PDF', busyText: 'Flattening…',
  desc: 'Lock filled-in forms, comments and stamps into the page so they can’t be changed.',
  long: 'Turn filled-in form fields, comments, highlights and stamps into a fixed part of the page, so they print as seen and can no longer be edited.',
  async setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { forms: true, notes: true };
    const msg = h('p', { class: 'muted small' }, 'Looking inside…');
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)));
    ctx.side.append(
      h('div', {}, check('Form fields', s.forms, (v) => { s.forms = v; up(); })),
      h('div', {}, check('Comments, highlights, stamps and drawings', s.notes, (v) => { s.notes = v; up(); })),
      msg);
    let fields = 0, notes = 0;
    try {
      const lib = await loadLib(doc);
      fields = lib.getForm().getFields().length;
      for (const p of lib.getPages()) for (const a of annotsOf(p)) if (!['Link', 'Popup', 'Widget'].includes(a.type)) notes++;
    } catch (err) { console.warn(err); }
    const up = () => {
      ctx.action.disabled = !((s.forms && fields) || (s.notes && notes));
      msg.textContent = `Found ${plural(fields, 'form field')} and ${plural(notes, 'comment or stamp')}.${!fields && !notes ? ' There is nothing to flatten.' : ''}`;
    };
    up();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const lib = await loadLib(doc);
    if (s.forms) {
      const form = lib.getForm();
      if (form.getFields().length) {
        try { form.flatten(); } catch (err) { console.warn(err); form.flatten({ updateFieldAppearances: false }); }
      }
    }
    if (s.notes) for (const page of lib.getPages()) flattenNotes(lib, page);
    return { files: [pdfOut(`${baseName(doc.name)}-flat.pdf`, await lib.save())], title: 'Your PDF is flattened' };
  },
};

function annotsOf(page) {
  const arr = page.node.Annots();
  if (!arr) return [];
  const ctx = page.doc.context;
  return arr.asArray().map((ref) => {
    const dict = ctx.lookup(ref);
    const sub = dict instanceof PDFDict ? dict.get(PDFName.of('Subtype')) : null;
    return { ref, dict, type: sub ? sub.toString().replace(/^\//, '') : '' };
  });
}

// Draws each comment's appearance onto the page, then removes the comment.
function flattenNotes(lib, page) {
  const ctx = lib.context;
  const annots = annotsOf(page);
  if (!annots.length) return;
  const keep = [];
  for (const a of annots) {
    if (!(a.dict instanceof PDFDict) || a.type === 'Link' || a.type === 'Widget') { keep.push(a.ref); continue; }
    if (a.type === 'Popup') continue;
    const flags = a.dict.get(PDFName.of('F'))?.asNumber?.() || 0;
    const ap = a.dict.lookup(PDFName.of('AP'));
    let n = ap instanceof PDFDict ? ap.get(PDFName.of('N')) : null;
    let stream = n && ctx.lookup(n);
    if (stream instanceof PDFDict && !(stream.dict)) { // several states: use the one in force
      const as = a.dict.get(PDFName.of('AS'));
      n = as ? stream.get(as) : null;
      stream = n && ctx.lookup(n);
    }
    const rect = a.dict.lookup(PDFName.of('Rect'));
    if (flags & 2 || !stream?.dict || !(rect instanceof PDFArray)) continue; // hidden, or nothing to draw
    if (!(n instanceof PDFRef)) n = ctx.register(stream);
    const [x1, y1, x2, y2] = rect.asArray().map((v) => v.asNumber());
    const bb = stream.dict.lookup(PDFName.of('BBox'));
    const mt = stream.dict.lookup(PDFName.of('Matrix'));
    let [bx1, by1, bx2, by2] = bb instanceof PDFArray ? bb.asArray().map((v) => v.asNumber()) : [0, 0, x2 - x1, y2 - y1];
    if (mt instanceof PDFArray) {
      const [ma, mb, mc, md, me, mf] = mt.asArray().map((v) => v.asNumber());
      const pts = [[bx1, by1], [bx2, by1], [bx1, by2], [bx2, by2]].map(([x, y]) => [ma * x + mc * y + me, mb * x + md * y + mf]);
      [bx1, by1, bx2, by2] = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    }
    const sx = (Math.abs(x2 - x1) || 1) / ((bx2 - bx1) || 1), sy = (Math.abs(y2 - y1) || 1) / ((by2 - by1) || 1);
    const name = page.node.newXObject('FlatNote', n);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, Math.min(x1, x2) - bx1 * sx, Math.min(y1, y2) - by1 * sy), drawObject(name), popGraphicsState());
  }
  if (keep.length) page.node.set(PDFName.of('Annots'), ctx.obj(keep));
  else page.node.delete(PDFName.of('Annots'));
}

/* ---------- DOCUMENT INFO ---------- */

const INFO = [['Title', 'title'], ['Author', 'author'], ['Subject', 'subject'], ['Keywords', 'keywords'], ['Made with', 'creator'], ['PDF made by', 'producer']];

const metadata = {
  id: 'metadata', keywords: 'properties title author subject keywords info document details edit remove privacy', title: 'Edit PDF info', icon: 'info', color: '#64748b', cat: 'edit', action: 'Save PDF', busyText: 'Saving…',
  desc: 'Change or remove the title, author and other details stored in a PDF.',
  long: 'See and change the details stored inside a PDF: title, author, subject, keywords and dates. Or clear them all before you share it.',
  async setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = {};
    const lib = await loadLib(doc);
    const d = (v) => (v ? new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
    s.title = lib.getTitle() || ''; s.author = lib.getAuthor() || ''; s.subject = lib.getSubject() || ''; s.keywords = lib.getKeywords() || '';
    s.creator = lib.getCreator() || ''; s.producer = lib.getProducer() || ''; s.created = d(lib.getCreationDate()); s.modified = d(lib.getModificationDate());
    const inputs = {};
    const fields = INFO.map(([label, k]) => field(label, inputs[k] = h('input', { class: 'field', value: s[k], oninput: (e) => (s[k] = e.target.value) })));
    const dates = h('div', { class: 'row2' },
      field('Created', inputs.created = h('input', { class: 'field', type: 'datetime-local', value: s.created, oninput: (e) => (s.created = e.target.value) })),
      field('Changed', inputs.modified = h('input', { class: 'field', type: 'datetime-local', value: s.modified, oninput: (e) => (s.modified = e.target.value) })));
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)), h('div', { class: 'x-form' }, ...fields, dates));
    ctx.side.append(
      h('p', {}, 'Change any detail on the left. An empty box removes that detail.'),
      h('button', { class: 'btn btn--ghost btn--block', onclick: () => { for (const k of Object.keys(inputs)) { s[k] = ''; inputs[k].value = ''; } toast('All details cleared. Save to keep the change.'); } }, 'Clear all details'),
      h('p', { class: 'muted small' }, 'Keywords: separate them with commas.'));
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const lib = await loadLib(doc);
    const info = lib.getInfoDict();
    const set = (key, v, fn) => { if (v.trim()) fn(v.trim()); else info.delete(PDFName.of(key)); };
    set('Title', s.title, (v) => lib.setTitle(v));
    set('Author', s.author, (v) => lib.setAuthor(v));
    set('Subject', s.subject, (v) => lib.setSubject(v));
    set('Keywords', s.keywords, (v) => lib.setKeywords(v.split(',').map((x) => x.trim()).filter(Boolean)));
    set('Creator', s.creator, (v) => lib.setCreator(v));
    const date = (key, v, fn) => { const t = v && new Date(v); if (t && !Number.isNaN(+t)) fn(t); else info.delete(PDFName.of(key)); };
    date('CreationDate', s.created, (v) => lib.setCreationDate(v));
    set('Producer', s.producer, (v) => lib.setProducer(v));
    date('ModDate', s.modified, (v) => lib.setModificationDate(v));
    // The XML copy of these details would disagree with the new ones, and some viewers show that copy.
    lib.catalog.delete(PDFName.of('Metadata'));
    return { files: [pdfOut(`${baseName(doc.name)}.pdf`, await lib.save({ updateFieldAppearances: false }))], title: 'Details saved' };
  },
};

/* ---------- EXTRACT IMAGES ---------- */

const extractImages = {
  id: 'extract-images', keywords: 'pictures photos get save export jpg png from pdf', title: 'Extract images', icon: 'images', color: '#ea580c', cat: 'convert', action: 'Extract images', busyText: 'Taking out the pictures…',
  desc: 'Save every picture inside a PDF as its own JPG or PNG.',
  long: 'Take every picture out of a PDF and save each one as its own file, at the size it is stored in the PDF.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { fmt: 'auto', small: true, pages: '' };
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)));
    ctx.side.append(
      field('Save as', segmented([['auto', 'JPG (PNG if see-through)'], ['png', 'PNG']], s.fmt, (v) => (s.fmt = v))),
      h('div', {}, check('Skip tiny pictures (icons and lines)', s.small, (v) => (s.small = v))),
      pagesInput('Pages (empty = all)', doc, ctx, (v) => (s.pages = v)));
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const OPS = window.pdfjsLib.OPS;
    const files = [];
    const seen = new Set();
    const base = baseName(doc.name);
    const idx = chosen(s.pages, doc.pages);
    for (const i of idx) {
      busy(`Looking at page ${i + 1} of ${doc.pages}…`);
      await tick();
      const pg = await doc.js.getPage(i + 1);
      const ol = await pg.getOperatorList();
      let n = 0;
      for (let k = 0; k < ol.fnArray.length; k++) {
        const fn = ol.fnArray[k];
        let img = null;
        if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) {
          const id = ol.argsArray[k][0];
          img = await new Promise((r) => (id.startsWith('g_') ? pg.commonObjs : pg.objs).get(id, r));
        } else if (fn === OPS.paintInlineImageXObject) img = ol.argsArray[k][0];
        if (!img || (s.small && (img.width < 48 || img.height < 48))) continue;
        const c = imageCanvas(img);
        if (!c) continue;
        const key = imageKey(c);
        if (seen.has(key)) continue;
        seen.add(key);
        const alpha = hasSeeThrough(c);
        const type = s.fmt === 'png' || alpha ? 'image/png' : 'image/jpeg';
        const blob = await new Promise((r) => c.toBlob(r, type, 0.93));
        files.push({ name: `${base}-page-${i + 1}-${++n}.${type === 'image/png' ? 'png' : 'jpg'}`, bytes: new Uint8Array(await blob.arrayBuffer()), type });
      }
      pg.cleanup();
    }
    if (!files.length) throw new Error(s.small ? 'No pictures were found. Untick “Skip tiny pictures” to also look for small ones.' : 'No pictures were found in this PDF.');
    return { files, zipName: `${base}-images.zip`, title: files.length > 1 ? `${files.length} pictures taken out` : 'Your picture is ready' };
  },
};

// A pdf.js decoded image -> canvas.
function imageCanvas(img) {
  const c = h('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  if (img.bitmap) { g.drawImage(img.bitmap, 0, 0); return c; }
  if (!img.data) return null;
  const id = g.createImageData(img.width, img.height);
  const out = id.data, src = img.data, n = img.width * img.height;
  if (img.kind === 3) out.set(src.subarray(0, out.length));
  else if (img.kind === 2) for (let p = 0, q = 0; p < n; p++, q += 3) { out[p * 4] = src[q]; out[p * 4 + 1] = src[q + 1]; out[p * 4 + 2] = src[q + 2]; out[p * 4 + 3] = 255; }
  else if (img.kind === 1) {
    const row = (img.width + 7) >> 3;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const v = (src[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      const o = (y * img.width + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
    }
  } else return null;
  g.putImageData(id, 0, 0);
  return c;
}
function imageKey(c) {
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let hsh = 0;
  for (let k = 0; k < d.length; k += Math.max(4, ((d.length / 4096) | 0) * 4)) hsh = (hsh * 31 + d[k] + d[k + 1] * 7 + d[k + 2] * 13) | 0;
  return `${c.width}x${c.height}:${hsh}`;
}
function hasSeeThrough(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let k = 3; k < d.length; k += 4) if (d[k] < 250) return true;
  return false;
}

/* ---------- EXTRACT TEXT ---------- */

const extractText = {
  id: 'extract-text', keywords: 'copy txt words get plain text export', title: 'Extract text', icon: 'text', color: '#0f766e', cat: 'convert', action: 'Extract text', busyText: 'Reading the text…',
  desc: 'Save all the text of a PDF as a plain .txt file.',
  long: 'Take all the text out of a PDF and save it as a plain text file you can open anywhere. Scans need OCR first.',
  setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { marks: true, pages: '' };
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)));
    ctx.side.append(
      h('div', {}, check('Mark where each page starts', s.marks, (v) => (s.marks = v))),
      pagesInput('Pages (empty = all)', doc, ctx, (v) => (s.pages = v)));
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state;
    const texts = await pageTexts(doc);
    const idx = chosen(s.pages, doc.pages);
    const parts = idx.map((i) => (s.marks ? `----- Page ${i + 1} -----\n` : '') + texts[i]);
    const text = parts.join(s.marks ? '\n\n' : '\n\n').trim();
    if (!idx.some((i) => texts[i].trim())) throw new Error('This PDF has no text to take out; it is probably a scan. Run OCR on it first, then try again.');
    const bytes = new TextEncoder().encode('﻿' + text.replace(/\n/g, '\r\n') + '\r\n');
    const words = (text.match(/\S+/g) || []).length;
    return { files: [{ name: `${baseName(doc.name)}.txt`, bytes, type: 'text/plain' }], title: 'Your text is ready', note: `${words.toLocaleString()} words from ${plural(idx.length, 'page')}.` };
  },
};

/* ---------- HEADER & FOOTER ---------- */

const headerFooter = {
  id: 'header-footer', keywords: 'top bottom text confidential date name every page running head', title: 'Header & footer', icon: 'headerFooter', color: '#9333ea', cat: 'edit', action: 'Add header & footer', wide: true,
  desc: 'Put your own text at the top or bottom of every page.',
  long: 'Add text to the top or bottom of every page, on the left, centre or right: a company name, “Confidential”, the date or page numbers.',
  setup(ctx) {
    const doc = ctx.items[0];
    const today = new Date().toLocaleDateString();
    const s = ctx.state = { slots: { tl: '', tc: '', tr: '', bl: '', bc: '', br: 'Page {page} of {pages}' }, size: 10, color: '#333333', margin: 24, skipFirst: false, pages: '', total: doc.pages, file: baseName(doc.name), today };
    const preview = previewPane(doc, (lib, idx, real) => stampHF(lib, idx, s, real));
    const up = () => preview.refresh();
    let last = null;
    const slot = (k, ph) => h('input', { class: 'field', placeholder: ph, value: s.slots[k], onfocus: (e) => (last = e.target), oninput: (e) => { s.slots[k] = e.target.value; up(); }, 'data-slot': k });
    const row = (label, keys) => field(label, h('div', { class: 'x-row3' }, slot(keys[0], 'Left'), slot(keys[1], 'Centre'), slot(keys[2], 'Right')));
    const chip = (tok, label) => h('button', { type: 'button', class: 'chip', onclick: () => {
      const inp = last || ctx.side.querySelector('[data-slot="bc"]');
      const at = inp.selectionStart ?? inp.value.length;
      inp.value = inp.value.slice(0, at) + tok + inp.value.slice(inp.selectionEnd ?? at);
      s.slots[inp.dataset.slot] = inp.value;
      inp.focus();
      up();
    } }, label);
    ctx.main.append(preview);
    ctx.side.append(
      row('Header (top)', ['tl', 'tc', 'tr']),
      row('Footer (bottom)', ['bl', 'bc', 'br']),
      h('p', { class: 'muted small' }, 'Add to the last box you clicked:'),
      h('div', { class: 'chips x-chips' }, chip('{page}', 'Page number'), chip('{pages}', 'Page count'), chip('{date}', 'Date'), chip('{file}', 'File name')),
      h('div', { class: 'row2' },
        field('Text size', h('input', { class: 'field', type: 'number', min: 6, max: 36, value: s.size, oninput: (e) => { s.size = Math.min(36, Math.max(6, +e.target.value || 10)); up(); } })),
        field('Colour', h('input', { type: 'color', class: 'swatch', value: s.color, oninput: (e) => { s.color = e.target.value; up(); } }))),
      field('Distance from the edge', segmented([[16, 'Small'], [24, 'Medium'], [40, 'Big']], s.margin, (v) => { s.margin = v; up(); })),
      h('div', {}, check('Leave the first page clean', s.skipFirst, (v) => { s.skipFirst = v; up(); })),
      pagesInput('Pages (empty = all)', doc, ctx, (v) => { s.pages = v; up(); }));
  },
  async run(ctx) {
    const doc = ctx.items[0];
    if (!Object.values(ctx.state.slots).some((v) => v.trim())) throw new Error('Type some text into at least one box.');
    const lib = await loadLib(doc);
    await stampHF(lib, lib.getPageIndices(), ctx.state);
    return { files: [pdfOut(`${baseName(doc.name)}-header-footer.pdf`, await lib.save())] };
  },
};

async function stampHF(lib, indexes, s, realIndex) {
  let pick;
  try { pick = new Set(chosen(s.pages, s.total)); } catch { pick = new Set([...Array(s.total).keys()]); }
  const fonts = {};
  for (const i of indexes) {
    const real = realIndex ?? i;
    if (!pick.has(real) || (s.skipFirst && real === 0)) continue;
    const page = lib.getPage(i);
    const f = pageFrame(page);
    for (const [k, raw] of Object.entries(s.slots)) {
      const text = raw.replace(/\{page\}/g, real + 1).replace(/\{pages\}/g, s.total).replace(/\{date\}/g, s.today).replace(/\{file\}/g, s.file).trim();
      if (!text) continue;
      const m = await textMark(lib, text, s.size, s.color, fonts);
      m.text = text;
      const cx = k[1] === 'l' ? s.margin + m.w / 2 : k[1] === 'r' ? f.W - s.margin - m.w / 2 : f.W / 2;
      const cy = k[0] === 't' ? s.margin + m.h / 2 : f.H - s.margin - m.h / 2;
      drawMark(page, m, cx, cy, s.size, s.color);
    }
  }
}

/* ---------- BATES NUMBERING ---------- */

const bates = {
  id: 'bates', keywords: 'legal numbering stamp exhibit discovery court law serial prefix', title: 'Bates numbering', icon: 'bates', color: '#7e22ce', cat: 'edit', multiple: true, action: 'Add Bates numbers', wide: true,
  desc: 'Stamp running numbers like ABC000001 on every page of one or many PDFs.',
  long: 'Give every page a unique running number such as CASE-000001, carried on across several files, as legal and audit papers need.',
  setup(ctx) {
    const s = ctx.state = { prefix: 'DOC-', suffix: '', start: 1, digits: 6, pos: 'br', size: 10, margin: 24, color: '#111111', rename: false };
    const label = (n) => `${s.prefix}${String(n).padStart(s.digits, '0')}${s.suffix}`;
    s.label = label;
    let previewDoc = ctx.items[0];
    let preview = null;
    const holder = h('div', {});
    const makePreview = () => {
      previewDoc = ctx.items[0];
      preview = previewPane(previewDoc, (lib, idx, real) => stampBates(lib, idx, s, s.start + real));
      holder.replaceChildren(preview);
    };
    const list = h('div', { class: 'cards x-bates-cards' });
    const range = h('p', { class: 'muted small' });
    const up = () => {
      preview?.refresh();
      let n = s.start;
      list.querySelectorAll('.x-range').forEach((el, k) => { const d = ctx.items[k]; el.textContent = `${label(n)} – ${label(n + d.pages - 1)}`; n += d.pages; });
      range.textContent = `${ctx.items.length > 1 ? plural(ctx.items.length, 'file') + ', ' : ''}${label(s.start)} to ${label(n - 1)}`;
    };
    const draw = () => {
      list.replaceChildren(...ctx.items.map((d) => {
        d.uid ||= uid();
        const card = fileCard(d, [
          ctx.items.length > 1 && h('button', { class: 'iconbtn card__x', 'aria-label': `Remove ${d.name}`, onclick: () => { ctx.items.splice(ctx.items.indexOf(d), 1); draw(); } }, icon('x')),
          ctx.items.length > 1 && h('span', { class: 'grip', title: 'Drag to reorder' }, icon('grip')),
          h('span', { class: 'x-range muted small' }),
        ].filter(Boolean));
        card.dataset.id = d.uid;
        return card;
      }), h('button', { class: 'card card--add', onclick: async () => { ctx.items.push(...(await ctx.addMore())); draw(); } }, icon('plus'), 'Add PDF'));
      if (previewDoc !== ctx.items[0]) makePreview();
      up();
    };
    sortable(list, (ids) => { ctx.items.sort((a, b) => ids.indexOf(a.uid) - ids.indexOf(b.uid)); draw(); });
    ctx.onDropMore = (more) => { ctx.items.push(...more); draw(); };
    const POS6 = ['tl', 'tc', 'tr', 'bl', 'bc', 'br'];
    const posGrid = h('div', { class: 'pos9 pos6' }, POS6.map((p) => h('button', { type: 'button', class: p === s.pos ? 'on' : '', 'aria-label': p, onclick: (e) => { s.pos = p; posGrid.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); up(); } })));
    const txt = (k) => h('input', { class: 'field', value: s[k], oninput: (e) => { s[k] = e.target.value; up(); } });
    makePreview();
    ctx.main.append(holder, list);
    ctx.side.append(
      h('div', { class: 'row2' }, field('Before the number', txt('prefix')), field('After the number', txt('suffix'))),
      h('div', { class: 'row2' },
        field('First number', h('input', { class: 'field', type: 'number', min: 0, value: s.start, oninput: (e) => { s.start = Math.max(0, parseInt(e.target.value, 10) || 0); up(); } })),
        field('Digits', h('input', { class: 'field', type: 'number', min: 1, max: 12, value: s.digits, oninput: (e) => { s.digits = Math.min(12, Math.max(1, +e.target.value || 6)); up(); } }))),
      field('Position', posGrid),
      h('div', { class: 'row2' },
        field('Text size', h('input', { class: 'field', type: 'number', min: 6, max: 36, value: s.size, oninput: (e) => { s.size = Math.min(36, Math.max(6, +e.target.value || 10)); up(); } })),
        field('Colour', h('input', { type: 'color', class: 'swatch', value: s.color, oninput: (e) => { s.color = e.target.value; up(); } }))),
      h('div', {}, check('Name each file by its numbers', s.rename, (v) => (s.rename = v))),
      range);
    draw();
  },
  async run(ctx) {
    const s = ctx.state;
    const files = [];
    let n = s.start;
    for (const [k, d] of ctx.items.entries()) {
      busy(`Numbering file ${k + 1} of ${ctx.items.length}…`);
      await tick();
      const lib = await loadLib(d);
      await stampBates(lib, lib.getPageIndices(), s, n);
      const name = s.rename ? `${safeName(s.label(n))}-${safeName(s.label(n + d.pages - 1))}.pdf` : `${baseName(d.name)}-bates.pdf`;
      files.push(pdfOut(name, await lib.save()));
      n += d.pages;
    }
    return { files, zipName: 'bates-numbered.zip', title: 'Bates numbers added', note: `${s.label(s.start)} to ${s.label(n - 1)}.` };
  },
};

// first: the number of indexes[0]; each next page counts up.
async function stampBates(lib, indexes, s, first) {
  const fonts = {};
  for (const [k, i] of indexes.entries()) {
    const page = lib.getPage(i);
    const f = pageFrame(page);
    const text = s.label(first + k);
    const m = await textMark(lib, text, s.size, s.color, fonts);
    m.text = text;
    const cx = s.pos[1] === 'l' ? s.margin + m.w / 2 : s.pos[1] === 'r' ? f.W - s.margin - m.w / 2 : f.W / 2;
    const cy = s.pos[0] === 't' ? s.margin + m.h / 2 : f.H - s.margin - m.h / 2;
    drawMark(page, m, cx, cy, s.size, s.color);
  }
}

/* ---------- BOOKMARKS ---------- */

const bookmarks = {
  id: 'bookmarks', keywords: 'outline table of contents chapters navigation toc', title: 'Bookmarks', icon: 'bookmarks', color: '#b45309', cat: 'edit', action: 'Save bookmarks', wide: true, busyText: 'Saving…',
  desc: 'Add, rename or remove the bookmarks (table of contents) of a PDF.',
  long: 'Add bookmarks so readers can jump to each chapter, or rename, move and remove the ones a PDF already has.',
  async setup(ctx) {
    const doc = ctx.items[0];
    const s = ctx.state = { rows: [], open: true };
    const list = h('div', { class: 'x-marks' });
    const empty = h('p', { class: 'muted' }, 'This PDF has no bookmarks yet. Add the first one.');
    const draw = () => {
      // A row can be at most one level deeper than the row above it.
      s.rows.forEach((r, k) => { r.level = Math.max(0, Math.min(r.level, k ? s.rows[k - 1].level + 1 : 0, 3)); });
      list.replaceChildren(...s.rows.map((r) => {
        r.id ||= uid();
        const el = h('div', { class: 'x-mark', 'data-id': r.id, style: { '--lv': r.level } },
          h('span', { class: 'grip', title: 'Drag to move' }, icon('grip')),
          h('input', { class: 'field x-mark__title', value: r.title, placeholder: 'Bookmark name', 'aria-label': 'Bookmark name', oninput: (e) => (r.title = e.target.value) }),
          h('label', { class: 'x-mark__page' }, 'Page', h('input', { class: 'field', type: 'number', min: 1, max: doc.pages, value: r.page + 1, oninput: (e) => (r.page = Math.min(doc.pages, Math.max(1, +e.target.value || 1)) - 1) })),
          h('button', { type: 'button', class: 'iconbtn', title: 'Move left (up a level)', 'aria-label': 'Up a level', onclick: () => { r.level--; draw(); } }, '⇤'),
          h('button', { type: 'button', class: 'iconbtn', title: 'Move right (inside the one above)', 'aria-label': 'Down a level', onclick: () => { r.level++; draw(); } }, '⇥'),
          h('button', { type: 'button', class: 'iconbtn', title: 'Remove', 'aria-label': 'Remove bookmark', onclick: () => { s.rows.splice(s.rows.indexOf(r), 1); draw(); } }, icon('x')));
        return el;
      }));
      empty.hidden = !!s.rows.length;
    };
    sortable(list, (ids) => { s.rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); draw(); });
    const add = () => {
      const lastPage = s.rows.length ? Math.min(doc.pages - 1, s.rows[s.rows.length - 1].page + 1) : 0;
      s.rows.push({ title: `Chapter ${s.rows.filter((r) => !r.level).length + 1}`, page: lastPage, level: 0 });
      draw();
      list.lastChild?.querySelector('input')?.select();
    };
    ctx.main.append(h('div', { class: 'hero-wrap' }, fileRow(doc)), empty, list,
      h('button', { class: 'btn btn--ghost', onclick: add }, icon('plus'), 'Add bookmark'));
    ctx.side.append(
      h('p', {}, 'Each bookmark jumps to a page. Use ⇥ to put a bookmark inside the one above it, and drag to change the order.'),
      h('div', {}, check('Show the bookmarks when the PDF opens', s.open, (v) => (s.open = v))),
      h('button', { class: 'btn btn--ghost btn--block', onclick: () => { s.rows = []; draw(); } }, 'Remove all bookmarks'));
    try { s.rows = (await readOutline(doc)).map((m) => ({ ...m, page: Math.max(0, m.page) })); } catch (err) { console.warn(err); }
    draw();
  },
  async run(ctx) {
    const doc = ctx.items[0];
    const lib = await loadLib(doc);
    const rows = ctx.state.rows.filter((r) => r.title.trim());
    writeOutline(lib, rows);
    if (rows.length && ctx.state.open) lib.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    else if (!rows.length) lib.catalog.delete(PDFName.of('PageMode'));
    return { files: [pdfOut(`${baseName(doc.name)}.pdf`, await lib.save())], title: rows.length ? 'Bookmarks saved' : 'Bookmarks removed', note: rows.length ? plural(rows.length, 'bookmark') + '.' : '' };
  },
};

// rows: [{ title, page, level }] in reading order -> the PDF's /Outlines.
export function writeOutline(lib, rows) {
  const ctx = lib.context;
  lib.catalog.delete(PDFName.of('Outlines'));
  if (!rows.length) return;
  const pages = lib.getPages();
  const root = { ref: ctx.nextRef(), kids: [] };
  const stack = [root];
  for (const r of rows) {
    const node = { r, ref: ctx.nextRef(), kids: [] };
    while (stack.length - 1 > r.level) stack.pop();
    node.parent = stack[stack.length - 1];
    node.parent.kids.push(node);
    stack.push(node);
  }
  const count = (n) => n.kids.reduce((t, k) => t + 1 + count(k), 0);
  const write = (n) => {
    n.kids.forEach((k, j) => {
      const page = pages[Math.min(pages.length - 1, k.r.page)];
      const d = {
        Title: PDFHexString.fromText(k.r.title.trim()), Parent: n.ref,
        Dest: ctx.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]),
      };
      if (j > 0) d.Prev = n.kids[j - 1].ref;
      if (j < n.kids.length - 1) d.Next = n.kids[j + 1].ref;
      if (k.kids.length) { d.First = k.kids[0].ref; d.Last = k.kids[k.kids.length - 1].ref; d.Count = PDFNumber.of(count(k)); }
      ctx.assign(k.ref, ctx.obj(d));
      write(k);
    });
  };
  write(root);
  ctx.assign(root.ref, ctx.obj({ Type: 'Outlines', First: root.kids[0].ref, Last: root.kids[root.kids.length - 1].ref, Count: PDFNumber.of(count(root)) }));
  lib.catalog.set(PDFName.of('Outlines'), root.ref);
}

export const EXTRA = [alternate, splitSize, splitMarks, splitText, splitHalf, nUp, resize, flip, deskew, grayscale, flatten, metadata, extractImages, extractText, headerFooter, bates, bookmarks];
