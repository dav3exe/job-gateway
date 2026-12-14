/**
 * One-time download of the local models into data/models (git-ignored), then a quick check that each one
 * loads and runs. Speech models come from a pinned Hugging Face revision and every file's SHA-256 is checked;
 * files already present at the right size are kept. Run: npm run models:download
 * (The desktop app downloads the same files through src/model-worker.ts.)
 */
import { downloadModels } from '../src/lib/model-download.js';
import { configureModels, isSemanticSearchSupported, loadTransformers, MODEL_DTYPE, MODELS, modelsDir } from '../src/lib/models.js';
import { loadSherpaSpeech } from '../src/lib/sherpa-speech.js';

const root = process.cwd();
console.log(`Downloading into ${modelsDir(root)}`);
let lastStep = '';
await downloadModels(root, ({ step, doneBytes, totalBytes }) => {
  if (step !== lastStep) console.log(`  ${step}`);
  lastStep = step;
  if (doneBytes === totalBytes) console.log(`  ${(totalBytes / 1e6).toFixed(0)} MB of speech models in place`);
});

configureModels(root, false);
if (isSemanticSearchSupported()) {
  const { pipeline } = await loadTransformers();
  const embed = await pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE });
  const vector = await embed('Backend developer, remote', { pooling: 'mean', normalize: true });
  console.log(`${MODELS.embeddings}: ok, ${String(vector.dims.at(-1))}-dimension vectors`);
  await embed.dispose();
} else {
  console.log(`${MODELS.embeddings}: skipped, search by meaning cannot run on this computer (${process.platform}-${process.arch})`);
}

const speech = await loadSherpaSpeech(root);
const silence = new Float32Array(16_000);
console.log(`Parakeet: ok (1 s of silence -> ${JSON.stringify(await speech.recognize(silence))})`);
console.log(`Language check: ok (1 s of silence -> ${speech.language(silence)})`);

console.log('Done. The gateway uses these files offline.');
