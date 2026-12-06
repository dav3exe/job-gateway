import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { env } from '@huggingface/transformers';

/** Local AI models, downloaded once by `npm run models:download` into data/models. */
export const MODELS = {
  transcription: 'onnx-community/whisper-tiny.en',
  embeddings: 'Xenova/all-MiniLM-L6-v2',
} as const;

/** 8-bit quantized weights: about 42 MB (Whisper tiny.en) and 23 MB (MiniLM), fast enough on CPU. */
export const MODEL_DTYPE = 'q8';

export function modelsDir(projectRoot: string): string {
  return join(projectRoot, 'data', 'models');
}

/**
 * Points transformers.js at the local model folder. The gateway runs with allowDownload false,
 * so after the one-time download nothing is fetched from Hugging Face.
 */
export function configureModels(projectRoot: string, allowDownload: boolean): void {
  env.cacheDir = modelsDir(projectRoot);
  env.localModelPath = modelsDir(projectRoot);
  env.allowLocalModels = true;
  env.allowRemoteModels = allowDownload;
}

/** Whether a model has been downloaded (its config file is in the cache). */
export function isModelDownloaded(projectRoot: string, model: string): boolean {
  return existsSync(join(modelsDir(projectRoot), model, 'config.json'));
}
