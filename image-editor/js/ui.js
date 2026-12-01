// Form controls and image views shared by every tool module.
import { h, icon, busy, tick, fmtSize, thumbUrl, readImage, isHeic, uid, toast } from './core.js?v=e066994';

/* ---------- small form controls ---------- */

export const field = (label, ...control) => h('label', { class: 'f' }, h('span', { class: 'f__label' }, label), ...control);
// For a group of buttons: a <div>, since a <label> would pass clicks to the first one.
export const group = (label, ...control) => h('div', { class: 'f' }, h('span', { class: 'f__label' }, label), ...control);

export function segmented(options, value, onChange) {
  const el = h('div', { class: 'seg', role: 'radiogroup' });
  const draw = () => el.replaceChildren(...options.map(([v, label]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '', onclick: () => { value = v; draw(); onChange(v); } }, label)));
  draw();
  el.set = (v) => { value = v; draw(); };
  return el;
}

export function choiceCards(options, value, onChange) {
  const el = h('div', { class: 'choices' });
  const draw = () => el.replaceChildren(...options.map(([v, title, sub]) =>
    h('button', { type: 'button', class: 'choice' + (v === value ? ' on' : ''), onclick: () => { value = v; draw(); onChange(v); } },
      h('strong', {}, title), sub && h('span', {}, sub))));
  draw();
  return el;
}

export const check = (label, checked, onChange) =>
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), h('span', {}, label));

export function slider(min, max, step, value, fmt, onInput) {
  const out = h('output', {}, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value, oninput: (e) => { out.textContent = fmt(+e.target.value); onInput(+e.target.value); } });
  return h('div', { class: 'slider' }, input, out);
}

export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------- image views ---------- */

// One card per image: its picture, name, size and pixel size.
export function imageCard(item, extra = []) {
  const meta = h('span', {}, fmtSize(item.size));
  const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
  const showDims = () => { if (img.naturalWidth) meta.textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${fmtSize(item.size)}`; };
  img.onload = showDims;
  if (isHeic(item.file)) {
    // Most browsers can't show HEIC directly: make a small copy to show.
    readImage(item.file, { maxSide: 400 }).then((c) => { img.src = c.toDataURL('image/jpeg', 0.8); }).catch(() => {});
  } else img.src = thumbUrl(item);
  return h('div', { class: 'card', 'data-id': item.uid ||= uid() },
    h('div', { class: 'card__page card__img' }, img),
    h('div', { class: 'card__meta' }, h('strong', { title: item.name }, item.name), meta),
    ...extra);
}

// The images a batch tool works on, with remove buttons and "Add more".
// decorate(card, item) can add per-image controls. Returns the grid element.
export function imageList(ctx, { decorate, onChange } = {}) {
  const grid = h('div', { class: 'cards' });
  const draw = () => {
    grid.replaceChildren(...ctx.items.map((item) => {
      const card = imageCard(item, [ctx.items.length > 1 && h('button', { class: 'iconbtn card__x', 'aria-label': `Remove ${item.name}`, onclick: () => { ctx.items.splice(ctx.items.indexOf(item), 1); draw(); onChange?.(); } }, icon('x'))]);
      decorate?.(card, item);
      return card;
    }), h('button', { class: 'card card--add', onclick: async () => { const more = await ctx.addMore(); if (more.length) { ctx.items.push(...more); draw(); onChange?.(); } } }, icon('plus'), 'Add more images'));
  };
  ctx.onDropMore = (more) => { ctx.items.push(...more); draw(); onChange?.(); };
  draw();
  grid.redraw = draw;
  return grid;
}

// Runs fn(item, index) for every image, showing progress. fn returns a
// result file ({ name, bytes, type }) or null to skip it.
export async function eachImage(ctx, verb, fn) {
  const files = [];
  const skipped = [];
  for (const [i, item] of ctx.items.entries()) {
    busy(ctx.items.length > 1 ? `${verb} ${i + 1} of ${ctx.items.length}…` : `${verb}…`);
    await tick();
    try {
      const r = await fn(item, i);
      if (r) files.push(r);
    } catch (err) {
      console.error(err);
      skipped.push(`${item.name}: ${err.message}`);
    }
  }
  busy(false);
  if (!files.length) throw new Error(skipped[0] || 'Nothing was made.');
  if (skipped.length) toast(`${skipped.length} image${skipped.length > 1 ? 's were' : ' was'} skipped. ${skipped[0]}`, 'bad');
  return files;
}

// A big, centred view of one image for single-image tools. Put a canvas in
// it with .show(canvas); the stage keeps its aspect and fits the space.
export function stage() {
  const el = h('div', { class: 'stage' });
  el.show = (node) => el.replaceChildren(node);
  return el;
}
