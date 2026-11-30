// Runs the ONNX models (background removal, upscaling) off the main thread,
// so the page stays responsive while the CPU works.
// ONNX Runtime Web 1.31.1, MIT: github.com/microsoft/onnxruntime
// Messages: { id, type: 'load', key, url, size, gpu } and
// { id, type: 'run', key, feeds: { name: [Float32Array, dims] }, outputs: [name] }.
// Replies: { id, progress } while downloading, then { id, ok, ... } or { id, error }.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.mjs';
const CACHE = 'image-tools-ai-v1';

let ort;
const models = new Map(); // key -> { url, session, ep }
let gpuBroken = false; // a GPU that failed once (driver reset, missing feature) is not tried again

// The model file, from this browser's cache, or downloaded once and kept there.
async function bytes(url, size, report) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch {} // no Cache Storage (private window): just download
  const hit = cache && await cache.match(url);
  if (hit) return { buf: await hit.arrayBuffer(), cached: true };
  const res = await fetch(url);
  if (!res.ok) throw new Error('The AI model could not be downloaded. Check your connection and try again.');
  const total = +res.headers.get('content-length') || size || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0, last = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    const pct = total ? Math.min(99, Math.floor((got / total) * 100)) : 0;
    if (pct !== last) { last = pct; report(pct); }
  }
  const blob = new Blob(parts);
  try { await cache?.put(url, new Response(blob, { headers: { 'content-type': 'application/octet-stream' } })); } catch {} // full disk: works, just not kept
  return { buf: await blob.arrayBuffer(), cached: false };
}

async function session(buf, useGpu) {
  if (useGpu && !gpuBroken && 'gpu' in navigator) {
    try {
      if (await navigator.gpu.requestAdapter()) return { session: await ort.InferenceSession.create(buf, { executionProviders: ['webgpu'] }), ep: 'webgpu' };
    } catch (err) { console.warn('WebGPU unavailable, using the CPU:', err.message); gpuBroken = true; }
  }
  return { session: await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] }), ep: 'wasm' };
}

const handlers = {
  async load({ id, key, url, size, gpu }) {
    if (models.has(key)) return { ep: models.get(key).ep, cached: true };
    if (!ort) {
      ort = await import(ORT);
      ort.env.logLevel = 'error';
    }
    const { buf, cached } = await bytes(url, size, (progress) => postMessage({ id, progress }));
    postMessage({ id, progress: 100 });
    const s = await session(buf, gpu);
    models.set(key, { url, size, ...s });
    return { ep: s.ep, cached };
  },
  async run({ key, feeds, outputs }) {
    const m = models.get(key);
    const tensors = Object.fromEntries(Object.entries(feeds).map(([k, [data, dims]]) => [k, new ort.Tensor('float32', data, dims)]));
    let res;
    try { res = await m.session.run(tensors, outputs); } catch (err) {
      if (m.ep !== 'webgpu') throw err;
      // The GPU gave up (out of memory, driver reset…): do it on the CPU instead.
      console.warn('WebGPU run failed, using the CPU:', err.message);
      gpuBroken = true;
      try { await m.session.release(); } catch {}
      const { buf } = await bytes(m.url, m.size, () => {});
      Object.assign(m, await session(buf, false));
      res = await m.session.run(tensors, outputs);
    }
    const out = {};
    for (const [k, t] of Object.entries(res)) out[k] = [t.data, t.dims];
    return { out, ep: m.ep, transfer: Object.values(out).map(([d]) => d.buffer) };
  },
};

onmessage = async ({ data }) => {
  try {
    const { transfer = [], ...r } = await handlers[data.type](data);
    postMessage({ id: data.id, ok: true, ...r }, transfer);
  } catch (err) {
    postMessage({ id: data.id, error: err?.message || String(err) });
  }
};
