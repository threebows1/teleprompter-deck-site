// Compress, resize, crop, rotate, and converting to and from JPG.
import { h, icon, loadScript, readImage, canvas, encode, out, rename, sameFormat, fmtSize, clamp, FORMATS } from '../core.js?v=e066994';
import { field, group, segmented, check, slider, imageList, eachImage, stage } from '../ui.js?v=e066994';
import { meta } from '../meta.js?v=e066994';

/* ---------- shared ---------- */

// Scales a canvas to w×h. Big reductions go in halves, which keeps fine
// detail that one big step would turn into jagged noise.
export function scaleTo(src, w, hh) {
  w = Math.max(1, Math.round(w)); hh = Math.max(1, Math.round(hh));
  let cur = src;
  while (cur.width / 2 >= w && cur.height / 2 >= hh) {
    const half = canvas(cur.width / 2, cur.height / 2);
    const g = half.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const c = canvas(w, hh);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, hh);
  return c;
}

const totals = (files, items) => {
  const before = items.reduce((n, i) => n + i.size, 0);
  const after = files.reduce((n, f) => n + f.bytes.size, 0);
  return { before, after };
};

const fmtField = (value, onChange, keep = true) => group('Save as', segmented([...(keep ? [['same', 'Original']] : []), ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], value, onChange));
const fmtFor = (choice, file) => (choice === 'same' ? sameFormat(file) : choice);

/* ---------- COMPRESS ---------- */

const LEVELS = { high: 0.86, balanced: 0.74, small: 0.56 };

// A PNG made smaller by cutting it to 256 colours (looks the same for most
// graphics and screenshots). UPNG and pako are MIT licensed.
async function smallPng(c) {
  await loadScript('https://cdn.jsdelivr.net/npm/pako@1.0.11/dist/pako.min.js');
  await loadScript('https://cdn.jsdelivr.net/npm/upng-js@2.1.0/UPNG.js');
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  return new Blob([window.UPNG.encode([data.buffer], c.width, c.height, 256)], { type: 'image/png' });
}

const compress = {
  ...meta('compress'), multiple: true, action: 'Compress images', busyText: 'Compressing…',
  setup(ctx) {
    const s = ctx.state = { level: 'balanced', fmt: 'same', max: 0 };
    ctx.main.append(imageList(ctx));
    ctx.side.append(
      group('How small', segmented([['high', 'Best look'], ['balanced', 'Balanced'], ['small', 'Smallest']], s.level, (v) => { s.level = v; })),
      h('p', { class: 'muted small' }, 'Balanced is usually less than half the size and looks the same. Smallest saves the most, with some softening.'),
      fmtField(s.fmt, (v) => { s.fmt = v; }),
      field('Largest side', h('select', { class: 'field', onchange: (e) => { s.max = +e.target.value; } },
        [[0, 'Keep the size'], [3840, '3840 px (4K)'], [2560, '2560 px'], [1920, '1920 px (Full HD)'], [1280, '1280 px']].map(([v, l]) => h('option', { value: v }, l)))),
      h('p', { class: 'muted small' }, 'Making big photos smaller in pixels saves the most of all.'));
  },
  async run(ctx) {
    const s = ctx.state;
    const files = await eachImage(ctx, 'Compressing', async (item) => {
      let c = await readImage(item.file);
      if (s.max && Math.max(c.width, c.height) > s.max) { const k = s.max / Math.max(c.width, c.height); c = scaleTo(c, c.width * k, c.height * k); }
      const fmt = fmtFor(s.fmt, item.file);
      let blob = fmt === 'png' ? (s.level === 'high' ? await encode(c, 'png') : await smallPng(c)) : await encode(c, fmt, LEVELS[s.level]);
      // Never hand back something bigger than what came in, in the same format.
      if (blob.size >= item.size && fmt === sameFormat(item.file) && !s.max) blob = item.file.slice(0, item.file.size, item.file.type || FORMATS[fmt].type);
      return out(rename(item.name, FORMATS[fmt].ext, 'small'), blob);
    });
    const { before, after } = totals(files, ctx.items);
    const saved = Math.round((1 - after / before) * 100);
    return {
      files, zipName: 'compressed-images.zip', title: files.length > 1 ? 'Your images are smaller' : 'Your image is smaller',
      note: saved > 0 ? `${fmtSize(before)} → ${fmtSize(after)}: ${saved}% smaller.` : 'These were already as small as they can get without losing quality, so they are unchanged.',
    };
  },
};

/* ---------- RESIZE ---------- */

const resize = {
  ...meta('resize'), multiple: true, action: 'Resize images', busyText: 'Resizing…',
  async setup(ctx) {
    const s = ctx.state = { mode: 'px', w: 0, h: 0, pct: 50, keep: true, grow: false, fmt: 'same' };
    ctx.main.append(imageList(ctx));
    // Start from the first picture's size.
    const first = await readImage(ctx.items[0].file, { maxSide: 0 }).catch(() => null);
    const ratio = first ? first.width / first.height : 1;
    s.w = first?.width || 1200; s.h = first?.height || 800;
    const W = h('input', { class: 'field', type: 'number', min: 1, max: 20000, value: s.w, 'aria-label': 'Width', oninput: () => { s.w = +W.value || 0; if (s.keep) { s.h = Math.round(s.w / ratio); H.value = s.h; } } });
    const H = h('input', { class: 'field', type: 'number', min: 1, max: 20000, value: s.h, 'aria-label': 'Height', oninput: () => { s.h = +H.value || 0; if (s.keep) { s.w = Math.round(s.h * ratio); W.value = s.w; } } });
    const px = h('div', { class: 'stack' },
      h('div', { class: 'row2' }, field('Width', h('div', { class: 'unit' }, W, h('span', {}, 'px'))), field('Height', h('div', { class: 'unit' }, H, h('span', {}, 'px')))),
      check('Keep the shape', s.keep, (v) => { s.keep = v; }),
      ctx.items.length > 1 && h('p', { class: 'muted small' }, 'With the shape kept, each picture fits inside this width and height.'));
    const pct = h('div', { class: 'stack', hidden: true }, field('Scale', slider(5, 400, 5, s.pct, (v) => `${v}%`, (v) => { s.pct = v; })));
    ctx.side.append(
      group('Resize by', segmented([['px', 'Pixels'], ['pct', 'Percent']], s.mode, (v) => { s.mode = v; px.hidden = v !== 'px'; pct.hidden = v !== 'pct'; })),
      px, pct,
      check('Don’t make small pictures bigger', !s.grow, (v) => { s.grow = !v; }),
      fmtField(s.fmt, (v) => { s.fmt = v; }));
  },
  async run(ctx) {
    const s = ctx.state;
    const files = await eachImage(ctx, 'Resizing', async (item) => {
      const c = await readImage(item.file);
      let w, hh;
      if (s.mode === 'pct') { w = c.width * s.pct / 100; hh = c.height * s.pct / 100; }
      else if (s.keep) { const k = Math.min((s.w || Infinity) / c.width, (s.h || Infinity) / c.height); w = c.width * k; hh = c.height * k; }
      else { w = s.w || c.width; hh = s.h || c.height; }
      if (!s.grow && (w > c.width || hh > c.height)) { const k = Math.min(c.width / w, c.height / hh); w *= k; hh *= k; }
      if (w * hh > 268e6) throw new Error('That would be too many pixels for a browser.');
      const fmt = fmtFor(s.fmt, item.file);
      const r = scaleTo(c, w, hh);
      return out(rename(item.name, FORMATS[fmt].ext, `${r.width}x${r.height}`), await encode(r, fmt, 0.92));
    });
    return { files, zipName: 'resized-images.zip', title: files.length > 1 ? 'Your images are resized' : 'Your image is resized' };
  },
};

/* ---------- CROP ---------- */

const RATIOS = [['free', 'Free'], ['1', '1:1'], ['1.3333', '4:3'], ['1.5', '3:2'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['0.8', '4:5']];

const crop = {
  ...meta('crop'), action: 'Crop image', busyText: 'Cropping…', wide: true,
  async setup(ctx) {
    const src = await readImage(ctx.items[0].file);
    const W = src.width, H = src.height;
    const s = ctx.state = { src, ratio: 'free', r: { x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.8 }, fmt: 'same' };
    const view = h('div', { class: 'crop' });
    const img = h('img', { src: src.toDataURL('image/jpeg', 0.9), alt: '', draggable: 'false' });
    const box = h('div', { class: 'crop__box' }, ...['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'].map((d) => h('span', { class: `crop__h crop__h--${d}`, 'data-h': d })));
    view.append(img, h('div', { class: 'crop__shade' }), box);
    const st = stage(); st.show(view);
    ctx.main.append(st);
    const nums = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, h('input', { class: 'field', type: 'number', min: 0, 'aria-label': k, onchange: (e) => { s.r[k] = +e.target.value || 0; fix(k === 'w' || k === 'h' ? k : null); draw(); } })]));
    // Keep the box inside the picture and in the chosen shape.
    const fix = (by) => {
      const r = s.r, k = +s.ratio;
      r.w = clamp(r.w, 8, W); r.h = clamp(r.h, 8, H);
      if (k) {
        if (by === 'h') r.w = r.h * k; else r.h = r.w / k;
        if (r.w > W) { r.w = W; r.h = W / k; }
        if (r.h > H) { r.h = H; r.w = H * k; }
      }
      r.x = clamp(r.x, 0, W - r.w); r.y = clamp(r.y, 0, H - r.h);
    };
    const draw = () => {
      const r = s.r;
      Object.assign(box.style, { left: (r.x / W) * 100 + '%', top: (r.y / H) * 100 + '%', width: (r.w / W) * 100 + '%', height: (r.h / H) * 100 + '%' });
      for (const k of ['x', 'y', 'w', 'h']) if (document.activeElement !== nums[k]) nums[k].value = Math.round(r[k]);
    };
    // Drag inside to move, drag a handle to resize.
    view.addEventListener('pointerdown', (e) => {
      const hd = e.target.dataset.h;
      if (!hd && !box.contains(e.target)) return;
      e.preventDefault();
      const k = W / img.clientWidth;
      const start = { ...s.r }, sx = e.clientX, sy = e.clientY;
      const move = (ev) => {
        const dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k, r = s.r;
        if (!hd) { r.x = start.x + dx; r.y = start.y + dy; fix(); return draw(); }
        if (hd.includes('e')) r.w = start.w + dx;
        if (hd.includes('s')) r.h = start.h + dy;
        if (hd.includes('w')) { r.w = clamp(start.w - dx, 8, start.x + start.w); r.x = start.x + start.w - r.w; }
        if (hd.includes('n')) { r.h = clamp(start.h - dy, 8, start.y + start.h); r.y = start.y + start.h - r.h; }
        r.w = Math.min(r.w, W - r.x); r.h = Math.min(r.h, H - r.y);
        if (+s.ratio) {
          const ratio = +s.ratio;
          if (hd === 'n' || hd === 's') r.w = r.h * ratio; else r.h = r.w / ratio;
          if (hd.includes('n')) r.y = start.y + start.h - r.h;
          if (hd.includes('w')) r.x = start.x + start.w - r.w;
          if (r.x + r.w > W || r.y + r.h > H || r.x < 0 || r.y < 0) Object.assign(r, start);
        }
        fix(); draw();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    ctx.side.append(
      group('Shape', h('div', { class: 'seg seg--wrap' }, RATIOS.map(([v, l]) => h('button', { type: 'button', class: v === s.ratio ? 'on' : '', onclick: (e) => {
        s.ratio = v; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
        if (+v) { const c = { x: s.r.x + s.r.w / 2, y: s.r.y + s.r.h / 2 }; s.r.w = Math.min(W, H * +v) * 0.9; s.r.h = s.r.w / +v; s.r.x = c.x - s.r.w / 2; s.r.y = c.y - s.r.h / 2; }
        fix(); draw();
      } }, l)))),
      h('div', { class: 'row2' }, field('Left', nums.x), field('Top', nums.y)),
      h('div', { class: 'row2' }, field('Width', nums.w), field('Height', nums.h)),
      h('p', { class: 'muted small' }, `The picture is ${W} × ${H} pixels. Drag the frame, or its corners and edges.`),
      fmtField(s.fmt, (v) => { s.fmt = v; }));
    draw();
  },
  async run(ctx) {
    const { src, r, fmt: choice } = ctx.state;
    const c = canvas(r.w, r.h);
    c.getContext('2d').drawImage(src, Math.round(r.x), Math.round(r.y), c.width, c.height, 0, 0, c.width, c.height);
    const item = ctx.items[0], fmt = fmtFor(choice, item.file);
    return { files: [out(rename(item.name, FORMATS[fmt].ext, 'cropped'), await encode(c, fmt, 0.92))], title: 'Your image is cropped', note: `${c.width} × ${c.height} pixels.` };
  },
};

/* ---------- ROTATE ---------- */

// Turns a canvas by a multiple of 90° and flips it.
export function turn(src, deg, flipH, flipV) {
  const q = ((deg % 360) + 360) % 360;
  const side = q === 90 || q === 270;
  const c = canvas(side ? src.height : src.width, side ? src.width : src.height);
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((q * Math.PI) / 180);
  g.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

const rotate = {
  ...meta('rotate'), multiple: true, action: 'Save images', busyText: 'Rotating…',
  setup(ctx) {
    const look = (card, it) => { card.querySelector('img').style.transform = `rotate(${it.deg || 0}deg) scale(${it.fh ? -1 : 1}, ${it.fv ? -1 : 1})`; };
    const btn = (ic, label, fn) => h('button', { class: 'iconbtn', type: 'button', title: label, 'aria-label': label, onclick: fn }, icon(ic));
    const list = imageList(ctx, {
      decorate: (card, it) => {
        // Flipping a turned picture flips it as it is shown.
        const flip = (k) => { if ((it.deg || 0) % 180) it[k === 'fh' ? 'fv' : 'fh'] = !it[k === 'fh' ? 'fv' : 'fh']; else it[k] = !it[k]; look(card, it); };
        card.append(h('div', { class: 'card__tools' },
          btn('rotateLeft', 'Turn left', () => { it.deg = (it.deg || 0) - 90; look(card, it); }),
          btn('rotateRight', 'Turn right', () => { it.deg = (it.deg || 0) + 90; look(card, it); }),
          btn('flipH', 'Flip sideways', () => flip('fh')),
          btn('flipV', 'Flip upside down', () => flip('fv'))));
        look(card, it);
      },
    });
    const all = (fn) => { ctx.items.forEach(fn); list.redraw(); };
    ctx.main.append(list);
    ctx.side.append(
      group('All images', h('div', { class: 'btn-grid' },
        h('button', { class: 'btn btn--soft', onclick: () => all((it) => { it.deg = (it.deg || 0) - 90; }) }, icon('rotateLeft'), 'Left'),
        h('button', { class: 'btn btn--soft', onclick: () => all((it) => { it.deg = (it.deg || 0) + 90; }) }, icon('rotateRight'), 'Right'),
        h('button', { class: 'btn btn--soft', onclick: () => all((it) => { if ((it.deg || 0) % 180) it.fv = !it.fv; else it.fh = !it.fh; }) }, icon('flipH'), 'Mirror'),
        h('button', { class: 'btn btn--soft', onclick: () => all((it) => { it.deg = 0; it.fh = it.fv = false; }) }, icon('undo'), 'Reset'))),
      h('p', { class: 'muted small' }, 'Or use the buttons under each picture to turn just that one.'));
  },
  async run(ctx) {
    const files = await eachImage(ctx, 'Rotating', async (it) => {
      if (!it.deg && !it.fh && !it.fv) return out(it.name, it.file.slice(0, it.file.size, it.file.type)); // untouched: keep the original bytes
      const fmt = sameFormat(it.file);
      return out(rename(it.name, FORMATS[fmt].ext, 'rotated'), await encode(turn(await readImage(it.file), it.deg || 0, it.fh, it.fv), fmt, 0.94));
    });
    return { files, zipName: 'rotated-images.zip', title: files.length > 1 ? 'Your images are turned' : 'Your image is turned' };
  },
};

/* ---------- CONVERT TO JPG ---------- */

const toJpg = {
  ...meta('to-jpg'), multiple: true, action: 'Convert to JPG', busyText: 'Converting…',
  setup(ctx) {
    const s = ctx.state = { q: 90, bg: '#ffffff' };
    ctx.main.append(imageList(ctx));
    ctx.side.append(
      field('Quality', slider(40, 100, 1, s.q, (v) => `${v}%`, (v) => { s.q = v; })),
      h('p', { class: 'muted small' }, '90% looks the same as the original for almost every photo.'),
      field('Fill see-through parts with', h('input', { class: 'field field--color', type: 'color', value: s.bg, oninput: (e) => { s.bg = e.target.value; } })),
      h('p', { class: 'muted small' }, 'JPG can’t be see-through. For an animated GIF, the first frame is used.'));
  },
  async run(ctx) {
    const s = ctx.state;
    const files = await eachImage(ctx, 'Converting', async (it) => out(rename(it.name, 'jpg'), await encode(await readImage(it.file), 'jpg', s.q / 100, s.bg)));
    return { files, zipName: 'jpg-images.zip', title: files.length > 1 ? 'Your JPGs are ready' : 'Your JPG is ready' };
  },
};

/* ---------- CONVERT FROM JPG ---------- */

// gifenc (MIT) makes GIFs: 256 colours per frame, chosen per frame.
const gifenc = () => import('https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js');
function addFrame(enc, lib, c, delay) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const palette = lib.quantize(data, 256);
  enc.writeFrame(lib.applyPalette(data, palette), c.width, c.height, { palette, delay });
}
// A frame of size w×h with the picture centred on white.
function fitFrame(src, w, hh) {
  const c = canvas(w, hh), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
  const k = Math.min(w / src.width, hh / src.height);
  const fit = scaleTo(src, src.width * k, src.height * k);
  g.drawImage(fit, (w - fit.width) / 2, (hh - fit.height) / 2);
  return c;
}

const fromJpg = {
  ...meta('from-jpg'), multiple: true, action: 'Convert', busyText: 'Converting…',
  setup(ctx) {
    const s = ctx.state = { to: 'png', anim: true, delay: 600, side: 800 };
    const gif = h('div', { class: 'stack', hidden: true },
      check('Put them together into one animated GIF', s.anim, (v) => { s.anim = v; anim.hidden = !v; }));
    const anim = h('div', { class: 'stack' },
      field('Time per picture', slider(100, 3000, 100, s.delay, (v) => `${(v / 1000).toFixed(1)} s`, (v) => { s.delay = v; })),
      field('Largest side', slider(200, 1600, 50, s.side, (v) => `${v} px`, (v) => { s.side = v; })),
      h('p', { class: 'muted small' }, 'The pictures play in the order shown. GIFs get large quickly, so keep them small.'));
    gif.append(anim);
    ctx.main.append(imageList(ctx));
    ctx.side.append(group('Convert to', segmented([['png', 'PNG'], ['webp', 'WebP'], ['gif', 'GIF']], s.to, (v) => { s.to = v; gif.hidden = v !== 'gif'; })), gif);
  },
  async run(ctx) {
    const s = ctx.state;
    if (s.to !== 'gif') {
      const files = await eachImage(ctx, 'Converting', async (it) => out(rename(it.name, s.to), await encode(await readImage(it.file), s.to, 0.95)));
      return { files, zipName: `${s.to}-images.zip`, title: files.length > 1 ? 'Your images are converted' : 'Your image is converted' };
    }
    const lib = await gifenc();
    if (s.anim && ctx.items.length > 1) {
      const enc = lib.GIFEncoder();
      let size;
      await eachImage(ctx, 'Adding frame', async (it) => {
        const c = await readImage(it.file);
        if (!size) { const k = Math.min(1, s.side / Math.max(c.width, c.height)); size = [Math.round(c.width * k), Math.round(c.height * k)]; }
        addFrame(enc, lib, fitFrame(c, ...size), s.delay);
        return { bytes: new Blob() };
      });
      enc.finish();
      return { files: [out('animation.gif', new Blob([enc.bytes()], { type: 'image/gif' }))], title: 'Your GIF is ready', note: `${ctx.items.length} frames, ${size[0]} × ${size[1]} pixels.` };
    }
    const files = await eachImage(ctx, 'Converting', async (it) => {
      const enc = lib.GIFEncoder();
      addFrame(enc, lib, await readImage(it.file), 0);
      enc.finish();
      return out(rename(it.name, 'gif'), new Blob([enc.bytes()], { type: 'image/gif' }));
    });
    return { files, zipName: 'gif-images.zip', title: files.length > 1 ? 'Your GIFs are ready' : 'Your GIF is ready' };
  },
};

export const BASIC = [compress, resize, crop, rotate, toJpg, fromJpg];
