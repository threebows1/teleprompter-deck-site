// Remove background: an AI model finds the subject; everything else becomes
// see-through, or a plain colour. Erase and Restore brushes fix what it missed.
//
// Model: ISNet "general use" from DIS (Highly Accurate Dichotomous Image
// Segmentation, Qin et al., ECCV 2022), github.com/xuebinqin/DIS, Apache-2.0.
// An fp16 ONNX copy of rembg's isnet-general-use.onnx, 90.7 MB:
// huggingface.co/techycoder/isnet-background-removal (Apache-2.0, pinned commit,
// sha256 d27e782d3bec1c787c5b6c612a1aae8526373a721540d4046939e8a75d2db949).
// Chosen over BiRefNet (MIT) because BiRefNet runs out of memory in WebAssembly
// and fails on common laptop GPUs; ISNet runs on both.
import { h, toast, busy, readImage, canvas, encode, out, rename } from '../core.js?v=8c4b328';
import { group, segmented, slider } from '../ui.js?v=8c4b328';
import { loadModel, runModel, toPlanar } from './engine.js?v=8c4b328';

const MODEL = 'https://huggingface.co/techycoder/isnet-background-removal/resolve/bc20f5367a527912f5492eefcefbe94b483ac210/model_fp16.onnx';
const SIZE = 1024; // the model's fixed input size
const PREVIEW = 1400;
const COLORS = ['#ffffff', '#000000', '#eef1f5', '#ffd43b', '#ff8787', '#74c0fc', '#8ce99a', '#b197fc'];

// The subject's mask at the model's size: alpha 0..255, as a canvas.
async function findSubject(src) {
  await loadModel('isnet', MODEL, { size: 90662600 });
  busy('Finding the subject…');
  const c = canvas(SIZE, SIZE);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, SIZE, SIZE);
  const x = toPlanar(g.getImageData(0, 0, SIZE, SIZE).data, SIZE * SIZE, [0.5, 0.5, 0.5]);
  const res = await runModel('isnet', { input_image: [x, [1, 3, SIZE, SIZE]] }, ['output_image']);
  const [m] = res.output_image;
  let lo = Infinity, hi = -Infinity;
  for (const v of m) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = hi > lo ? 1 / (hi - lo) : 0;
  const a = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) a[i] = (m[i] - lo) * k;
  return a;
}

// A soft round dab of the brush at (x, y), radius r, on a stroke layer.
function dab(g, x, y, r) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, '#000');
  grad.addColorStop(0.65, '#000');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

// The mask as a canvas, its edges soft (as found) or crisp.
function maskCanvas(a, edge) {
  const c = canvas(SIZE, SIZE);
  const g = c.getContext('2d');
  const id = g.createImageData(SIZE, SIZE);
  for (let i = 0; i < a.length; i++) {
    let v = a[i];
    v = edge === 'sharp' ? Math.min(1, Math.max(0, (v - 0.5) * 4 + 0.5)) : v < 0.03 ? 0 : v > 0.97 ? 1 : v;
    id.data[i * 4 + 3] = Math.round(v * 255);
  }
  g.putImageData(id, 0, 0);
  return c;
}

// The AI's mask at w×h with the brush strokes applied: erased parts cleared,
// restored parts made solid. The two stroke layers never overlap.
function finalMask(mask, erase, restore, w, hh) {
  const c = canvas(w, hh);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(mask, 0, 0, w, hh);
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(erase, 0, 0, w, hh);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(restore, 0, 0, w, hh);
  return c;
}

// ghost: also show what was removed, faintly, so you can see where to paint.
function cutOut(src, mask, w, hh, fill, ghost = false) {
  const c = canvas(w, hh);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, hh);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0, w, hh);
  if (ghost) {
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = 0.28;
    g.drawImage(src, 0, 0, w, hh);
    g.globalAlpha = 1;
  }
  if (fill) {
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = fill;
    g.fillRect(0, 0, w, hh);
  }
  return c;
}

// Before | after, with a handle to drag between them.
function compare() {
  const after = h('canvas', { class: 'ai-cmp__after' });
  const before = h('canvas', { class: 'ai-cmp__before' });
  const line = h('span', { class: 'ai-cmp__line' }, h('span', { class: 'ai-cmp__knob' }));
  const set = (v) => { before.style.clipPath = `inset(0 ${100 - v}% 0 0)`; line.style.left = v + '%'; };
  const range = h('input', { type: 'range', min: 0, max: 100, value: 50, class: 'ai-cmp__range', 'aria-label': 'Compare before and after', oninput: (e) => set(+e.target.value) });
  const ring = h('span', { class: 'ai-brush', hidden: true });
  const el = h('div', { class: 'ai-cmp' }, after, before, line, range,
    h('span', { class: 'ai-cmp__tag ai-cmp__tag--l' }, 'Before'), h('span', { class: 'ai-cmp__tag ai-cmp__tag--r' }, 'After'), ring);
  set(50);
  el.after = after;
  el.ring = ring;
  el.paint = (on) => { el.classList.toggle('ai-cmp--paint', on); if (!on) ring.hidden = true; };
  el.draw = (orig, result, transparent) => {
    for (const [cv, src] of [[before, orig], [after, result]]) {
      cv.width = src.width; cv.height = src.height;
      cv.getContext('2d').drawImage(src, 0, 0);
    }
    after.classList.toggle('checker', transparent);
  };
  return el;
}

export const removeBg = {
  action: 'Save image',
  busyText: 'Saving…',
  wide: true,
  setup(ctx) {
    const item = ctx.items[0];
    const st = { fill: '', edge: 'soft', fmt: 'png', alpha: null, src: null, small: null, tool: 'look', brush: 40, mask: null, erase: null, restore: null, undo: [] };
    ctx.action.disabled = true;
    const view = compare();
    const stageEl = h('div', { class: 'stage ai-stage' }, h('p', { class: 'muted' }, 'Opening…'));
    ctx.main.append(stageEl);

    const draw = () => {
      if (!st.alpha) return;
      if (!st.mask) st.mask = maskCanvas(st.alpha, st.edge);
      const w = st.small.width, hh = st.small.height;
      const mask = finalMask(st.mask, st.erase, st.restore, w, hh);
      view.draw(st.small, cutOut(st.small, mask, w, hh, st.fill, st.tool !== 'look'), !st.fill);
    };
    let queued = false;
    const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

    // Brushes: drag on the picture to erase or restore.
    const copy = (c) => { const d = canvas(c.width, c.height); d.getContext('2d').drawImage(c, 0, 0); return d; };
    const undoBtn = h('button', { type: 'button', class: 'btn btn--soft', disabled: true, onclick: () => undo() }, 'Undo');
    const resetBtn = h('button', { type: 'button', class: 'btn btn--soft', disabled: true, onclick: () => {
      st.undo.push([copy(st.erase), copy(st.restore)]);
      for (const c of [st.erase, st.restore]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
      marks(); draw();
    } }, 'Reset');
    const marks = () => { undoBtn.disabled = !st.undo.length; resetBtn.disabled = !st.undo.length; };
    const undo = () => {
      const last = st.undo.pop();
      if (!last) return;
      [st.erase, st.restore] = last;
      marks(); draw();
    };
    let stroke = null;
    const at = (e) => {
      const r = view.after.getBoundingClientRect();
      const k = view.after.width / r.width;
      return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, r: (st.brush / 2) * k, rect: r };
    };
    const moveRing = (e) => {
      const p = at(e);
      const host = view.getBoundingClientRect();
      Object.assign(view.ring.style, { left: e.clientX - host.left + 'px', top: e.clientY - host.top + 'px', width: st.brush + 'px', height: st.brush + 'px' });
      view.ring.hidden = e.clientX < p.rect.left || e.clientX > p.rect.right || e.clientY < p.rect.top || e.clientY > p.rect.bottom;
    };
    const paintTo = (p) => {
      const [on, off] = st.tool === 'erase' ? [st.erase, st.restore] : [st.restore, st.erase];
      const go = on.getContext('2d'), gf = off.getContext('2d');
      gf.globalCompositeOperation = 'destination-out';
      const from = stroke.last || p;
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / Math.max(1, p.r * 0.25)));
      for (let i = 1; i <= n; i++) {
        const x = from.x + ((p.x - from.x) * i) / n, y = from.y + ((p.y - from.y) * i) / n;
        dab(go, x, y, p.r);
        dab(gf, x, y, p.r);
      }
      gf.globalCompositeOperation = 'source-over';
      stroke.last = p;
      redraw();
    };
    view.addEventListener('pointerdown', (e) => {
      if (st.tool === 'look' || !st.alpha || e.button) return;
      e.preventDefault();
      st.undo.push([copy(st.erase), copy(st.restore)]);
      if (st.undo.length > 20) st.undo.shift();
      marks();
      stroke = {};
      view.setPointerCapture(e.pointerId);
      paintTo(at(e));
    });
    view.addEventListener('pointermove', (e) => {
      if (st.tool === 'look') return;
      moveRing(e);
      if (stroke) paintTo(at(e));
    });
    const endStroke = () => { stroke = null; };
    view.addEventListener('pointerup', endStroke);
    view.addEventListener('pointercancel', endStroke);
    view.addEventListener('pointerleave', () => { view.ring.hidden = true; });
    const onKey = (e) => {
      if (!live()) { document.removeEventListener('keydown', onKey); return; }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && st.undo.length && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); undo(); }
    };
    document.addEventListener('keydown', onKey);

    const brushHint = h('p', { class: 'muted small' }, 'Compare: drag the line to see before and after. Erase: paint over bits the AI kept by mistake. Restore: paint to bring back parts it removed (shown faintly).');
    const brushSize = group('Brush size', slider(6, 160, 2, st.brush, (v) => v + ' px', (v) => { st.brush = v; }));
    const tools = h('div', { class: 'ai-touch', hidden: true },
      group('Touch up', segmented([['look', 'Compare'], ['erase', 'Erase'], ['restore', 'Restore']], st.tool, (v) => {
        st.tool = v;
        view.paint(v !== 'look');
        brushSize.hidden = v === 'look';
        draw();
      })),
      brushSize,
      h('div', { class: 'ai-touch__btns' }, undoBtn, resetBtn),
      brushHint);
    brushSize.hidden = true;

    const custom = h('input', { type: 'color', class: 'ai-swatch ai-swatch--pick', value: '#2b8a3e', 'aria-label': 'Pick any colour', title: 'Any colour', oninput: (e) => pick(e.target.value) });
    const swatches = h('div', { class: 'ai-swatches' },
      h('button', { type: 'button', class: 'ai-swatch checker on', 'data-c': '', title: 'See-through', 'aria-label': 'See-through background', onclick: () => pick('') }),
      COLORS.map((c) => h('button', { type: 'button', class: 'ai-swatch', 'data-c': c, style: { background: c }, title: c, 'aria-label': `Background ${c}`, onclick: () => pick(c) })),
      custom);
    const fmtRow = group('Save as', segmented([['png', 'PNG'], ['jpg', 'JPG']], st.fmt, (v) => { st.fmt = v; }));
    fmtRow.hidden = true;
    const pick = (c) => {
      st.fill = c;
      swatches.querySelectorAll('.ai-swatch').forEach((b) => b.classList.toggle('on', b === custom ? !!c && !COLORS.includes(c) : b.dataset.c === c));
      fmtRow.hidden = !c;
      draw();
    };
    const retry = h('button', { class: 'btn btn--soft', hidden: true, onclick: () => start() }, 'Try again');

    ctx.side.append(
      group('Background', swatches),
      h('p', { class: 'muted small' }, 'Leave it see-through (saved as PNG), or put a colour behind the subject.'),
      group('Edges', segmented([['soft', 'Soft'], ['sharp', 'Crisp']], st.edge, (v) => { st.edge = v; st.mask = null; draw(); })),
      tools,
      fmtRow,
      retry,
      h('p', { class: 'muted small ai-note' }, 'The AI runs on this device. The first time, it downloads its model (about 90 MB) and keeps it in this browser.'));

    const live = () => stageEl.isConnected;
    const start = async () => {
      retry.hidden = true;
      try {
        if (!st.src) {
          st.src = await readImage(item.file, { maxSide: 6000 });
          const k = Math.min(1, PREVIEW / Math.max(st.src.width, st.src.height));
          st.small = canvas(st.src.width * k, st.src.height * k);
          st.small.getContext('2d').drawImage(st.src, 0, 0, st.small.width, st.small.height);
          st.erase = canvas(st.small.width, st.small.height);
          st.restore = canvas(st.small.width, st.small.height);
          view.draw(st.small, st.small, false);
          stageEl.replaceChildren(view);
        }
        const alpha = await findSubject(st.src);
        if (!live()) return;
        st.alpha = alpha;
        st.mask = null;
        tools.hidden = false;
        draw();
        ctx.action.disabled = false;
      } catch (err) {
        console.error(err);
        if (!live()) return;
        toast(err.message || 'The background could not be removed.', 'bad');
        retry.hidden = !st.src;
        if (!st.src) stageEl.replaceChildren(h('p', { class: 'muted' }, err.message));
      } finally {
        if (live()) busy(false);
      }
    };
    st.run = () => {
      const mask = finalMask(maskCanvas(st.alpha, st.edge), st.erase, st.restore, st.src.width, st.src.height);
      return cutOut(st.src, mask, st.src.width, st.src.height, st.fill);
    };
    ctx.ai = st;
    start();
  },
  async run(ctx) {
    const st = ctx.ai;
    if (!st?.alpha) throw new Error('Wait for the subject to be found first.');
    const fmt = st.fill ? st.fmt : 'png';
    const blob = await encode(st.run(), fmt, 0.92, st.fill || '#ffffff');
    return { files: [out(rename(ctx.items[0].name, fmt, 'no-bg'), blob)], title: 'Your image is ready' };
  },
};
