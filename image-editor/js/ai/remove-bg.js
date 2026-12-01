// Remove background: an AI model finds the subject; everything else becomes
// see-through, or a plain colour.
//
// Model: ISNet "general use" from DIS (Highly Accurate Dichotomous Image
// Segmentation, Qin et al., ECCV 2022), github.com/xuebinqin/DIS, Apache-2.0.
// An fp16 ONNX copy of rembg's isnet-general-use.onnx, 90.7 MB:
// huggingface.co/techycoder/isnet-background-removal (Apache-2.0, pinned commit,
// sha256 d27e782d3bec1c787c5b6c612a1aae8526373a721540d4046939e8a75d2db949).
// Chosen over BiRefNet (MIT) because BiRefNet runs out of memory in WebAssembly
// and fails on common laptop GPUs; ISNet runs on both.
import { h, toast, busy, readImage, canvas, encode, out, rename } from '../core.js?v=e066994';
import { group, segmented } from '../ui.js?v=e066994';
import { loadModel, runModel, toPlanar } from './engine.js?v=e066994';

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

function cutOut(src, mask, w, hh, fill) {
  const c = canvas(w, hh);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, hh);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0, w, hh);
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
  const el = h('div', { class: 'ai-cmp' }, after, before, line, range,
    h('span', { class: 'ai-cmp__tag ai-cmp__tag--l' }, 'Before'), h('span', { class: 'ai-cmp__tag ai-cmp__tag--r' }, 'After'));
  set(50);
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
    const st = { fill: '', edge: 'soft', fmt: 'png', alpha: null, src: null, small: null };
    ctx.action.disabled = true;
    const view = compare();
    const stageEl = h('div', { class: 'stage ai-stage' }, h('p', { class: 'muted' }, 'Opening…'));
    ctx.main.append(stageEl);

    const draw = () => {
      if (!st.alpha) return;
      const mask = maskCanvas(st.alpha, st.edge);
      view.draw(st.small, cutOut(st.small, mask, st.small.width, st.small.height, st.fill), !st.fill);
    };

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
      group('Edges', segmented([['soft', 'Soft'], ['sharp', 'Crisp']], st.edge, (v) => { st.edge = v; draw(); })),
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
          view.draw(st.small, st.small, false);
          stageEl.replaceChildren(view);
        }
        const alpha = await findSubject(st.src);
        if (!live()) return;
        st.alpha = alpha;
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
      const mask = maskCanvas(st.alpha, st.edge);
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
