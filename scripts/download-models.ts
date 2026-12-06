/**
 * One-time download of the two local models into data/models (git-ignored), then a quick check
 * that each one loads and runs. Run: npm run models:download
 */
import { pipeline } from '@huggingface/transformers';
import { configureModels, MODEL_DTYPE, MODELS, modelsDir } from '../src/lib/models.js';

const root = process.cwd();
configureModels(root, true);
console.log(`Downloading into ${modelsDir(root)}`);

const embed = await pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE });
const vector = await embed('Backend developer, remote', { pooling: 'mean', normalize: true });
console.log(`${MODELS.embeddings}: ok, ${String(vector.dims.at(-1))}-dimension vectors`);
await embed.dispose();

const transcribe = await pipeline('automatic-speech-recognition', MODELS.transcription, { dtype: MODEL_DTYPE });
const silence = new Float32Array(16_000);
const result = await transcribe(silence);
console.log(`${MODELS.transcription}: ok (1 s of silence -> ${JSON.stringify(result)})`);
await transcribe.dispose();

console.log('Done. The gateway uses these files offline.');
