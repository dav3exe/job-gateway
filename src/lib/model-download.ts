import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  configureModels,
  isModelDownloaded,
  isSemanticSearchSupported,
  isSpeechModelDownloaded,
  loadTransformers,
  MODEL_DTYPE,
  MODELS,
  SPEECH_MODELS,
  speechModelFile,
  type SpeechModel,
} from './models.js';

/** Which local models are present: search by meaning (MiniLM) and speech (Parakeet plus the language check). */
export interface ModelsPresent {
  search: boolean;
  speech: boolean;
  /** False where search by meaning cannot run on this computer, so its model is never downloaded. */
  searchSupported: boolean;
}

export function modelsPresent(root: string): ModelsPresent {
  const searchSupported = isSemanticSearchSupported();
  return {
    searchSupported,
    search: searchSupported && isModelDownloaded(root, MODELS.embeddings),
    speech: isSpeechModelDownloaded(root, SPEECH_MODELS.parakeet) && isSpeechModelDownloaded(root, SPEECH_MODELS.language),
  };
}

export interface DownloadProgress {
  /** What is being fetched, in words. */
  step: string;
  /** Speech model bytes fetched so far (files already present count as fetched) and in all. */
  doneBytes: number;
  totalBytes: number;
}

const SPEECH: readonly SpeechModel[] = [SPEECH_MODELS.parakeet, SPEECH_MODELS.language];
/** About 766 MB: the speech models, which are most of the download. MiniLM adds about 23 MB. */
export const SPEECH_BYTES = SPEECH.flatMap((model) => model.files).reduce<number>((sum, file) => sum + file.bytes, 0);

async function sha256Of(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

/**
 * Downloads the local models into <root>/data/models: MiniLM through transformers.js, and the speech models
 * from one pinned Hugging Face revision with every file's SHA-256 checked. Files already present at the right
 * size are kept, so a stopped download carries on where it stopped. Nothing is kept that fails its check.
 * MiniLM is skipped where search by meaning cannot run.
 */
export async function downloadModels(root: string, onProgress: (progress: DownloadProgress) => void = () => undefined): Promise<void> {
  configureModels(root, true);
  let doneBytes = 0;
  const report = (step: string) => {
    onProgress({ step, doneBytes, totalBytes: SPEECH_BYTES });
  };

  if (isSemanticSearchSupported()) {
    report('Search model');
    const { pipeline } = await loadTransformers();
    const embed = await pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE });
    await embed.dispose();
  }

  for (const model of SPEECH) {
    await fetchSpeechModel(root, model, (bytes, step) => {
      doneBytes += bytes;
      report(step);
    });
  }
  configureModels(root, false);
}

async function fetchSpeechModel(root: string, model: SpeechModel, add: (bytes: number, step: string) => void): Promise<void> {
  const step = model === SPEECH_MODELS.parakeet ? 'Speech model' : 'Language check';
  for (const file of model.files) {
    const target = speechModelFile(root, model, file.name);
    if (existsSync(target) && statSync(target).size === file.bytes) {
      add(file.bytes, step);
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    const url = `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.name}`;
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`Download failed (${String(response.status)}): ${model.folder}/${file.name}`);
    const partial = `${target}.part`;
    let received = 0;
    let reported = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        // About every 4 MB, so progress moves without a message per chunk.
        if (received - reported >= 4_000_000) {
          add(received - reported, step);
          reported = received;
        }
        done(null, chunk);
      },
    });
    try {
      await streamPipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), count, createWriteStream(partial));
      if ((await sha256Of(partial)) !== file.sha256) throw new Error(`${file.name} does not match its expected SHA-256; nothing was kept.`);
    } catch (error) {
      rmSync(partial, { force: true });
      throw error;
    }
    renameSync(partial, target);
    add(file.bytes - reported, step);
  }
}
