// Blur faces: faces are found for you and shown as boxes. Click a box to
// leave that face alone; drag on the picture to cover something by hand.
//
// Face finder: MediaPipe Tasks Vision 1.2.0 (Apache-2.0, github.com/google-ai-edge/mediapipe)
// with the BlazeFace full-range model (blaze_face_full_range.tflite, 1.1 MB,
// Apache-2.0, from storage.googleapis.com/mediapipe-models). Full range finds
// the small faces in group photos; big pictures are also searched in tiles.
import { h, toast, busy, readImage, canvas, encode, out, rename, sameFormat, clamp, uid } from '../core.js';
import { group, segmented, slider } from '../ui.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/1/blaze_face_full_range.tflite';
const PREVIEW = 1600;

let detector = null;
async function faceFinder() {
  if (!detector) {
    detector = (async () => {
      const { FilesetResolver, FaceDetector } = await import(`${MP}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
      return FaceDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.45,
      });
    })();
    detector.catch(() => { detector = null; });
  }
  return detector;
}

const iou = (a, b) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = x * y;
  return i / Math.min(a.w * a.h, b.w * b.h); // overlap of the smaller box
};

// Face boxes in the picture's pixels: the whole picture, then overlapping
// tiles so small faces in a big crowd shot are found too.
async function findFaces(src) {
  const det = await faceFinder();
  const W = src.width, H = src.height;
  const found = [];
  const look = (x, y, w, hh) => {
    let view = src;
    if (x || y || w !== W || hh !== H) {
      view = canvas(w, hh);
      view.getContext('2d').drawImage(src, x, y, w, hh, 0, 0, w, hh);
    }
    for (const d of det.detect(view).detections) {
      const b = d.boundingBox;
      found.push({ x: x + b.originX, y: y + b.originY, w: b.width, h: b.height, score: d.categories[0]?.score || 0 });
    }
  };
  look(0, 0, W, H);
  const side = Math.min(W, H);
  if (Math.max(W, H) > 900) {
    const t = Math.max(480, Math.round(side * 0.55));
    const step = Math.round(t * 0.7);
    const starts = (n) => { const s = []; for (let v = 0; ; v += step) { s.push(Math.max(0, Math.min(v, n - t))); if (v + t >= n) return s; } };
    for (const y of starts(H)) for (const x of starts(W)) look(x, y, Math.min(t, W), Math.min(t, H));
  }
  // Keep the surest box where several cover the same face.
  found.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of found) if (!keep.some((k) => iou(k, f) > 0.4)) keep.push(f);
  // The detector's box is tight; grow it to take in hair, ears and chin.
  return keep.map((f) => {
    const gx = f.w * 0.18, top = f.h * 0.35, bottom = f.h * 0.12;
    const x = clamp(f.x - gx, 0, W), y = clamp(f.y - top, 0, H);
    return { id: uid(), x, y, w: Math.min(W - x, f.w + 2 * gx), h: Math.min(H - y, f.h + top + bottom), on: true, auto: true };
  });
}

const canFilter = (() => { try { return 'filter' in canvas(1, 1).getContext('2d'); } catch { return false; } })();

// Hides each box (an oval inside it) on canvas c, which shows the source at scale k.
function hide(c, src, boxes, mode, strength, k) {
  const g = c.getContext('2d');
  for (const b of boxes) {
    if (!b.on) continue;
    const x = b.x * k, y = b.y * k, w = Math.max(2, b.w * k), hh = Math.max(2, b.h * k);
    const size = Math.max(w, hh);
    const piece = canvas(w, hh);
    const pg = piece.getContext('2d');
    if (mode === 'pixelate') {
      // Blocks: bigger at higher strength, never fewer than 4 across a face.
      const n = Math.max(4, Math.round(26 - strength * 2.2));
      const cell = size / n;
      const tiny = canvas(Math.max(1, w / cell), Math.max(1, hh / cell));
      tiny.getContext('2d').drawImage(src, b.x, b.y, b.w, b.h, 0, 0, tiny.width, tiny.height);
      pg.imageSmoothingEnabled = false;
      pg.drawImage(tiny, 0, 0, w, hh);
    } else {
      const r = size * (0.03 + strength * 0.012);
      if (canFilter) {
        // Blur a wider piece so the edges of the oval are blurred too.
        const m = Math.ceil(r * 2);
        const wide = canvas(w + 2 * m, hh + 2 * m);
        wide.getContext('2d').drawImage(src, b.x - m / k, b.y - m / k, b.w + (2 * m) / k, b.h + (2 * m) / k, 0, 0, wide.width, wide.height);
        pg.filter = `blur(${r}px)`;
        pg.drawImage(wide, -m, -m);
        pg.filter = 'none';
      } else {
        // No canvas filter (older Safari): shrink and enlarge twice.
        const tiny = canvas(Math.max(1, w / r), Math.max(1, hh / r));
        tiny.getContext('2d').drawImage(src, b.x, b.y, b.w, b.h, 0, 0, tiny.width, tiny.height);
        const mid = canvas(Math.max(2, w / (r / 3)), Math.max(2, hh / (r / 3)));
        mid.getContext('2d').drawImage(tiny, 0, 0, mid.width, mid.height);
        pg.drawImage(mid, 0, 0, w, hh);
      }
    }
    g.save();
    g.beginPath();
    g.ellipse(x + w / 2, y + hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2);
    g.clip();
    g.drawImage(piece, x, y);
    g.restore();
  }
  return c;
}

export const blurFace = {
  action: 'Save image',
  busyText: 'Saving…',
  wide: true,
  setup(ctx) {
    const item = ctx.items[0];
    const st = { boxes: [], mode: 'blur', strength: 6, src: null, k: 1 };
    ctx.ai = st;
    ctx.action.disabled = true;
    const view = h('canvas', { class: 'ai-faces__img' });
    const layer = h('div', { class: 'ai-faces__boxes' });
    const pic = h('div', { class: 'ai-faces' }, view, layer);
    const stageEl = h('div', { class: 'stage ai-stage' }, h('p', { class: 'muted' }, 'Opening…'));
    const count = h('p', { class: 'ai-count' });
    ctx.main.append(stageEl, h('p', { class: 'muted small ai-hint' }, 'Click a box to leave that face as it is. Drag on the picture to hide anything else.'));

    const draw = () => {
      if (!st.src) return;
      const g = view.getContext('2d');
      g.drawImage(st.src, 0, 0, view.width, view.height);
      hide(view, st.src, st.boxes, st.mode, st.strength, st.k);
      layer.replaceChildren(...st.boxes.map((b) => h('button', {
        type: 'button', class: 'ai-box' + (b.on ? '' : ' off'),
        style: { left: (b.x / st.src.width) * 100 + '%', top: (b.y / st.src.height) * 100 + '%', width: (b.w / st.src.width) * 100 + '%', height: (b.h / st.src.height) * 100 + '%' },
        title: b.on ? 'Hidden. Click to leave it as it is' : 'Not hidden. Click to hide it',
        'aria-label': b.on ? 'Hidden area, click to keep it visible' : 'Visible area, click to hide it',
        'aria-pressed': String(b.on),
        onpointerdown: (e) => e.stopPropagation(),
        onclick: () => { b.on = !b.on; draw(); },
      }, !b.auto && h('span', { class: 'ai-box__x', title: 'Remove this box', onclick: (e) => { e.stopPropagation(); st.boxes.splice(st.boxes.indexOf(b), 1); draw(); } }, '×'))));
      const on = st.boxes.filter((b) => b.on).length;
      const auto = st.boxes.filter((b) => b.auto).length;
      count.textContent = `${auto ? `${auto} face${auto > 1 ? 's' : ''} found` : 'No faces found'} · ${on} area${on === 1 ? '' : 's'} will be hidden`;
      ctx.action.disabled = !on;
    };

    // Drag on the picture to add a box.
    let drag = null;
    layer.addEventListener('pointerdown', (e) => {
      if (!st.src || e.button) return;
      const r = layer.getBoundingClientRect();
      const px = (cx, cy) => [clamp((cx - r.left) / r.width, 0, 1) * st.src.width, clamp((cy - r.top) / r.height, 0, 1) * st.src.height];
      const [x0, y0] = px(e.clientX, e.clientY);
      const ghost = h('div', { class: 'ai-box ai-box--new' });
      layer.append(ghost);
      drag = { px, x0, y0, ghost };
      layer.setPointerCapture(e.pointerId);
    });
    layer.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [x1, y1] = drag.px(e.clientX, e.clientY);
      const x = Math.min(drag.x0, x1), y = Math.min(drag.y0, y1);
      drag.box = { x, y, w: Math.abs(x1 - drag.x0), h: Math.abs(y1 - drag.y0) };
      Object.assign(drag.ghost.style, { left: (x / st.src.width) * 100 + '%', top: (y / st.src.height) * 100 + '%', width: (drag.box.w / st.src.width) * 100 + '%', height: (drag.box.h / st.src.height) * 100 + '%' });
    });
    const end = () => {
      if (!drag) return;
      const b = drag.box;
      drag.ghost.remove();
      drag = null;
      const min = Math.max(st.src.width, st.src.height) * 0.01;
      if (b && b.w > min && b.h > min) st.boxes.push({ id: uid(), ...b, on: true, auto: false });
      draw();
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);

    ctx.side.append(
      count,
      group('Hide with', segmented([['blur', 'Blur'], ['pixelate', 'Pixelate']], st.mode, (v) => { st.mode = v; draw(); })),
      group('Strength', slider(1, 10, 1, st.strength, (v) => String(v), (v) => { st.strength = v; draw(); })),
      h('p', { class: 'muted small ai-note' }, 'Faces are found on this device; your picture is not uploaded. Check the result: a face turned away or in shadow can be missed.'));

    (async () => {
      try {
        const src = await readImage(item.file);
        if (!stageEl.isConnected) return;
        st.src = src;
        st.k = Math.min(1, PREVIEW / Math.max(src.width, src.height));
        view.width = Math.round(src.width * st.k);
        view.height = Math.round(src.height * st.k);
        stageEl.replaceChildren(pic);
        draw();
        busy('Looking for faces…');
        st.boxes = await findFaces(src);
        if (!stageEl.isConnected) return;
        draw();
        if (!st.boxes.length) toast('No faces were found. Drag on the picture to hide areas by hand.');
      } catch (err) {
        console.error(err);
        if (stageEl.isConnected) toast(/load|fetch|import/i.test(err.message) ? 'The face finder could not be loaded. Check your connection and try again.' : err.message, 'bad');
      } finally {
        if (stageEl.isConnected) busy(false);
      }
    })();
  },
  async run(ctx) {
    const st = ctx.ai;
    const item = ctx.items[0];
    const c = canvas(st.src.width, st.src.height);
    c.getContext('2d').drawImage(st.src, 0, 0);
    hide(c, st.src, st.boxes, st.mode, st.strength, 1);
    const fmt = sameFormat(item.file);
    const blob = await encode(c, fmt, 0.92);
    return { files: [out(rename(item.name, fmt, 'blurred'), blob)], title: 'Your image is ready' };
  },
};
