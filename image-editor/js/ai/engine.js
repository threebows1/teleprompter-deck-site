// The main-thread side of the AI tools: talks to worker.js, shows model
// downloads in the busy overlay, and a Stop button for long jobs.
import { h, busy, toast } from '../core.js?v=e066994';

let worker = null;
let seq = 0;
const calls = new Map();

function call(msg, transfer = [], onProgress) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js?v=e066994', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const c = calls.get(data.id);
      if (!c) return;
      if ('progress' in data) return c.onProgress?.(data.progress);
      calls.delete(data.id);
      data.error ? c.reject(new Error(data.error)) : c.resolve(data);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      for (const c of calls.values()) c.reject(new Error('The AI part of Image Tools could not start. Check your connection and try again.'));
      calls.clear();
      worker = null;
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, ...msg }, transfer);
  });
}

// Loads a model once per visit. The first time it is downloaded (progress in
// the overlay) and kept in this browser's cache for next time.
const loaded = new Map();
export function loadModel(key, url, { size = 0, gpu = true } = {}) {
  if (!loaded.has(key)) {
    busy('Getting the AI ready…');
    const p = call({ type: 'load', key, url, size, gpu }, [], (pct) => {
      busy(pct >= 100 ? 'Getting the AI ready…' : `Downloading the AI model (first time only)… ${pct}%`);
    }).then((r) => {
      if (!r.cached) toast('The AI model is saved in this browser, so next time it starts straight away.');
      return r;
    });
    loaded.set(key, p);
    p.catch(() => loaded.delete(key));
  }
  return loaded.get(key);
}

// feeds: { name: [Float32Array, dims] }. Resolves to { name: [data, dims] }.
export async function runModel(key, feeds, outputs) {
  const transfer = Object.values(feeds).map(([d]) => d.buffer);
  return (await call({ type: 'run', key, feeds, outputs }, transfer)).out;
}

// A Stop button in the busy overlay while a long job runs. stop.on is true
// once pressed; stop.check() throws so the job ends where it is.
export function stopButton(label = 'Stop') {
  const stop = { on: false };
  const btn = h('button', { class: 'btn btn--ghost ai-stop', type: 'button', onclick: () => { stop.on = true; btn.disabled = true; btn.textContent = 'Stopping…'; } }, label);
  document.querySelector('#busy .busy__box')?.append(btn);
  stop.check = () => { if (stop.on) throw new Error('Stopped. Nothing was saved.'); };
  stop.remove = () => btn.remove();
  return stop;
}

// Plain RGBA pixels of a canvas region as planar float RGB (0..1), optionally
// normalised: (v / 255 - mean) / std.
export function toPlanar(data, n, mean = [0, 0, 0], std = [1, 1, 1]) {
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = (data[i * 4 + k] / 255 - mean[k]) / std[k];
  return x;
}
