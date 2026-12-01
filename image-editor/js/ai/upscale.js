// Upscale image: an AI model makes the picture 4× bigger, adding detail;
// for 2× the 4× result is scaled down by half, as Real-ESRGAN itself does.
//
// Model: Real-ESRGAN general v3 ×4 (realesr-general-x4v3, SRVGGNetCompact,
// 1.2 M parameters), github.com/xinntao/Real-ESRGAN, BSD-3-Clause. The official
// weights as ONNX (4.9 MB), kept in site/vendor/ai with its licence.
// The picture is done in small tiles: memory stays low, and progress shows.
import { h, toast, busy, readImage, canvas, encode, out, rename, hasAlpha } from '../core.js?v=e066994';
import { group, segmented } from '../ui.js?v=e066994';
import { loadModel, runModel, toPlanar, stopButton } from './engine.js?v=e066994';

const MODEL = new URL('../../vendor/ai/realesr-general-x4v3.onnx', import.meta.url).href;
const MAX_OUT = 8000; // longest side of a result
const TILE = 128; // larger tiles have hung some laptop GPUs
const PAD = 10; // overlap so tile edges don't show

// The input size that keeps the result within MAX_OUT.
const fit = (w, hh, scale) => {
  const k = Math.min(1, MAX_OUT / (Math.max(w, hh) * scale));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(hh * k)), shrunk: k < 1 };
};

// The picture at `scale` (2 or 4): every tile goes through the ×4 model and is
// placed at the asked size, so a 2× result never needs a 4× canvas.
async function enlarge(src, scale, stop) {
  const W = src.width, H = src.height;
  const S = 4;
  const data = src.getContext('2d').getImageData(0, 0, W, H).data;
  const dst = canvas(W * scale, H * scale);
  const dg = dst.getContext('2d');
  dg.imageSmoothingQuality = 'high';
  const piece = canvas(TILE * S, TILE * S);
  const pg = piece.getContext('2d');
  const tw = Math.min(W, TILE + 2 * PAD), th = Math.min(H, TILE + 2 * PAD);
  const xs = [], ys = [];
  for (let x = 0; x < W; x += TILE) xs.push(x);
  for (let y = 0; y < H; y += TILE) ys.push(y);
  const total = xs.length * ys.length;
  let done = 0;
  const tile = new Uint8ClampedArray(tw * th * 4);
  for (const y of ys) {
    for (const x of xs) {
      stop.check();
      // A same-size window around the tile, moved inside the picture at the edges.
      const wx = Math.max(0, Math.min(W - tw, x - PAD)), wy = Math.max(0, Math.min(H - th, y - PAD));
      for (let r = 0; r < th; r++) tile.set(data.subarray(((wy + r) * W + wx) * 4, ((wy + r) * W + wx + tw) * 4), r * tw * 4);
      const res = await runModel('esr', { input: [toPlanar(tile, tw * th), [1, 3, th, tw]] }, ['output']);
      const [o] = res.output;
      // Keep only this tile's own part of the result.
      const cw = Math.min(TILE, W - x), ch = Math.min(TILE, H - y);
      const ox = (x - wx) * S, oy = (y - wy) * S, OW = tw * S, n = OW * th * S;
      const img = new ImageData(cw * S, ch * S);
      const p = img.data;
      for (let r = 0; r < ch * S; r++) {
        for (let c = 0; c < cw * S; c++) {
          const i = (oy + r) * OW + ox + c, j = (r * cw * S + c) * 4;
          p[j] = o[i] * 255; p[j + 1] = o[n + i] * 255; p[j + 2] = o[2 * n + i] * 255; p[j + 3] = 255;
        }
      }
      if (scale === S) dg.putImageData(img, x * S, y * S);
      else { pg.putImageData(img, 0, 0); dg.drawImage(piece, 0, 0, cw * S, ch * S, x * scale, y * scale, cw * scale, ch * scale); }
      done++;
      busy(`Upscaling… ${Math.floor((done / total) * 100)}%`);
    }
  }
  return dst;
}

export const upscale = {
  action: 'Upscale image',
  busyText: 'Upscaling…',
  wide: true,
  setup(ctx) {
    const item = ctx.items[0];
    const st = { scale: 2, fmt: 'png', src: null };
    ctx.ai = st;
    ctx.action.disabled = true;
    const stageEl = h('div', { class: 'stage ai-stage' }, h('p', { class: 'muted' }, 'Opening…'));
    const info = h('div', { class: 'ai-info' });
    const drawInfo = () => {
      if (!st.src) return;
      const { w, h: hh, shrunk } = fit(st.src.width, st.src.height, st.scale);
      const ow = w * st.scale, oh = hh * st.scale;
      const tiles = Math.ceil(w / TILE) * Math.ceil(hh / TILE);
      // replaceChildren would show a `false` as text; skip them.
      info.replaceChildren(...[
        h('p', {}, h('span', { class: 'muted' }, 'Now '), h('strong', {}, `${st.src.width} × ${st.src.height}`)),
        h('p', {}, h('span', { class: 'muted' }, 'After '), h('strong', {}, `${ow} × ${oh}`)),
        shrunk && h('p', { class: 'ai-warn small' }, `This picture is already large. Results are capped at ${MAX_OUT} px a side, so it is first scaled to ${w} × ${hh}.`),
        tiles > 60 && h('p', { class: 'muted small' }, 'A big picture can take several minutes. You can stop at any time.')].filter(Boolean));
    };
    ctx.main.append(stageEl);
    ctx.side.append(
      group('Make it', segmented([[2, '2× bigger'], [4, '4× bigger']], st.scale, (v) => { st.scale = v; drawInfo(); })),
      group('Save as', segmented([['png', 'PNG'], ['jpg', 'JPG']], st.fmt, (v) => { st.fmt = v; })),
      info,
      h('p', { class: 'muted small ai-note' }, 'The AI runs on this device; your picture is not uploaded.'));
    readImage(item.file).then((c) => {
      if (!stageEl.isConnected) return;
      st.src = c;
      st.alpha = hasAlpha(c);
      stageEl.replaceChildren(h('img', { src: c.toDataURL('image/jpeg', 0.85), alt: '', class: st.alpha ? 'checker' : '' }));
      drawInfo();
      ctx.action.disabled = false;
    }).catch((err) => { stageEl.replaceChildren(h('p', { class: 'muted' }, err.message)); toast(err.message, 'bad'); });
  },
  async run(ctx) {
    const st = ctx.ai;
    const { w, h: hh } = fit(st.src.width, st.src.height, st.scale);
    let src = st.src;
    if (w !== src.width) {
      src = canvas(w, hh);
      const g = src.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(st.src, 0, 0, w, hh);
    }
    await loadModel('esr', MODEL, { size: 4866420 });
    busy('Upscaling… 0%');
    const stop = stopButton();
    let res;
    try { res = await enlarge(src, st.scale, stop); } finally { stop.remove(); }
    busy('Saving…');
    if (st.alpha) {
      // The model sees colour only: the see-through parts come from the original, enlarged smoothly.
      const g = res.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(src, 0, 0, res.width, res.height);
    }
    const blob = await encode(res, st.fmt, 0.92);
    return {
      files: [out(rename(ctx.items[0].name, st.fmt, `${st.scale}x`), blob)],
      title: 'Your image is ready',
      note: `${res.width} × ${res.height} pixels.`,
    };
  },
};
