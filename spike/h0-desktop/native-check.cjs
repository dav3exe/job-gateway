// Runs in an Electron utilityProcess (the same kind of process the gateway runs in) and loads
// every native module the gateway needs, doing one small real operation with each.
const results = {};

async function check(name, fn) {
  const started = Date.now();
  try {
    results[name] = { ok: true, detail: await fn(), ms: Date.now() - started };
  } catch (error) {
    results[name] = { ok: false, detail: String(error && error.message ? error.message : error).slice(0, 300) };
  }
}

(async () => {
  await check('better-sqlite3', () => {
    const Database = require('better-sqlite3');
    const db = new Database(':memory:');
    const { v } = db.prepare('select sqlite_version() as v').get();
    db.close();
    return `SQLite ${v}`;
  });
  await check('sharp', async () => {
    const sharp = require('sharp');
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#ffffff' } }).png().toBuffer();
    return `made a ${png.length}-byte PNG (libvips ${sharp.versions.vips})`;
  });
  await check('onnxruntime-node', async () => {
    const ort = require('onnxruntime-node');
    const t = new ort.Tensor('float32', new Float32Array([1, 2, 3]), [3]);
    return `loaded, backends: ${Object.keys(ort.env.versions || {}).join(', ') || 'n/a'}, tensor ${t.dims}`;
  });
  await check('sherpa-onnx-node', () => {
    const sherpa = require('sherpa-onnx-node');
    return `loaded, version ${sherpa.version || 'n/a'}, has OfflineRecognizer: ${typeof sherpa.OfflineRecognizer === 'function'}`;
  });
  results.runtime = { ok: true, detail: `Node ${process.versions.node}, Electron ${process.versions.electron}, ${process.platform}-${process.arch}` };
  process.parentPort.postMessage(results);
})();
