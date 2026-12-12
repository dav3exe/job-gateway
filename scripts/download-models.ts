/**
 * One-time download of the local models into data/models (git-ignored), then a quick check that each one
 * loads and runs. Speech models come from a pinned Hugging Face revision and every file's SHA-256 is checked;
 * files already present at the right size are kept. Run: npm run models:download
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { pipeline } from '@huggingface/transformers';
import { loadSherpaSpeech } from '../src/lib/sherpa-speech.js';
import { configureModels, MODEL_DTYPE, MODELS, modelsDir, SPEECH_MODELS, speechModelFile, type SpeechModel } from '../src/lib/models.js';

const root = process.cwd();
configureModels(root, true);
console.log(`Downloading into ${modelsDir(root)}`);

async function sha256Of(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

async function fetchSpeechModel(model: SpeechModel): Promise<void> {
  for (const file of model.files) {
    const target = speechModelFile(root, model, file.name);
    if (existsSync(target) && statSync(target).size === file.bytes) continue;
    mkdirSync(dirname(target), { recursive: true });
    const url = `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.name}`;
    console.log(`  ${model.folder}/${file.name} (${(file.bytes / 1e6).toFixed(1)} MB)`);
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`Download failed (${String(response.status)}): ${url}`);
    const partial = `${target}.part`;
    await streamPipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(partial));
    const hash = await sha256Of(partial);
    if (hash !== file.sha256) {
      rmSync(partial, { force: true });
      throw new Error(`${file.name} does not match its expected SHA-256; nothing was kept.`);
    }
    renameSync(partial, target);
  }
}

const embed = await pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE });
const vector = await embed('Backend developer, remote', { pooling: 'mean', normalize: true });
console.log(`${MODELS.embeddings}: ok, ${String(vector.dims.at(-1))}-dimension vectors`);
await embed.dispose();

await fetchSpeechModel(SPEECH_MODELS.parakeet);
await fetchSpeechModel(SPEECH_MODELS.language);
const speech = await loadSherpaSpeech(root);
const silence = new Float32Array(16_000);
console.log(`Parakeet: ok (1 s of silence -> ${JSON.stringify(await speech.recognize(silence))})`);
console.log(`Language check: ok (1 s of silence -> ${speech.language(silence)})`);

console.log('Done. The gateway uses these files offline.');
