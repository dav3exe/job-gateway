import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Local AI models, downloaded once by `npm run models:download` into data/models. */
export const MODELS = {
  embeddings: 'Xenova/all-MiniLM-L6-v2',
} as const;

/** 8-bit quantized weights: about 23 MB (MiniLM), fast enough on CPU. */
export const MODEL_DTYPE = 'q8';

export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** A model run by sherpa-onnx: files fetched from one pinned Hugging Face revision into data/models/<folder>. */
export interface SpeechModel {
  folder: string;
  repo: string;
  revision: string;
  files: readonly ModelFile[];
}

/**
 * Speech models (sherpa-onnx int8 builds). Parakeet Unified EN 0.6B turns English speech into text (about
 * 660 MB, about 1 GB of memory while it runs). Whisper tiny, multilingual, only decides which language a voice
 * note is in (about 100 MB), so notes in other languages are not turned into wrong English.
 */
export const SPEECH_MODELS = {
  parakeet: {
    folder: 'parakeet-unified-en-0.6b-int8',
    repo: 'csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming',
    revision: '8c3a10fb13408c7a7054f6898958bf1c64a8d6c7',
    files: [
      { name: 'encoder.int8.onnx', bytes: 654_040_552, sha256: '6716910b7a0833997fec7a410494c995d70124001a0e9b66d6370d6aced577e0' },
      { name: 'decoder.int8.onnx', bytes: 7_257_753, sha256: 'a5e223392c90e75f8144cdb5eb95af7625db389e39edef2bd1a9c872b3298fe6' },
      { name: 'joiner.int8.onnx', bytes: 1_735_860, sha256: '869f43f7d24595c55581ad3bf249a935fb8a71389fbdaa7504b9f46f93140f8a' },
      { name: 'tokens.txt', bytes: 8_952, sha256: 'dc0b4584ab2e4ddbf888425c076c61b736e7356a015250db7d307e6f1a8188ff' },
    ],
  },
  language: {
    folder: 'whisper-tiny-lid',
    repo: 'csukuangfj/sherpa-onnx-whisper-tiny',
    revision: '65176e2deb88badc814a94058666cadccc29b61c',
    files: [
      { name: 'tiny-encoder.int8.onnx', bytes: 12_937_772, sha256: 'd24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434' },
      { name: 'tiny-decoder.int8.onnx', bytes: 89_855_401, sha256: 'd2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925' },
    ],
  },
} as const satisfies Record<string, SpeechModel>;

export function modelsDir(projectRoot: string): string {
  return join(projectRoot, 'data', 'models');
}

/** Where one file of a speech model is kept. */
export function speechModelFile(projectRoot: string, model: SpeechModel, name: string): string {
  return join(modelsDir(projectRoot), model.folder, name);
}

/** The computers onnxruntime-node 1.30.0 (pinned by transformers.js 4.3.2) has a build for. Intel Macs have none. */
const ONNX_RUNTIME_BUILDS = new Set(['darwin-arm64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']);

/**
 * Whether search by meaning can run on this computer. The speech models do not depend on this: sherpa-onnx-node
 * brings its own runtime.
 */
export function isSemanticSearchSupported(platform: string = process.platform, arch: string = process.arch): boolean {
  return ONNX_RUNTIME_BUILDS.has(`${platform}-${arch}`);
}

let modelSettings: { dir: string; allowDownload: boolean } | undefined;

/**
 * Points transformers.js at the local model folder. The gateway runs with allowDownload false,
 * so after the one-time download nothing is fetched from Hugging Face.
 */
export function configureModels(projectRoot: string, allowDownload: boolean): void {
  modelSettings = { dir: modelsDir(projectRoot), allowDownload };
}

/**
 * Loads transformers.js with the settings from configureModels. Never import it at the top of a file: loading it
 * loads onnxruntime-node, which throws where it has no build (see isSemanticSearchSupported) and would stop the gateway.
 */
export async function loadTransformers() {
  if (!modelSettings) throw new Error('configureModels must run before transformers.js is loaded.');
  const transformers = await import('@huggingface/transformers');
  transformers.env.cacheDir = modelSettings.dir;
  transformers.env.localModelPath = modelSettings.dir;
  transformers.env.allowLocalModels = true;
  transformers.env.allowRemoteModels = modelSettings.allowDownload;
  return transformers;
}

/** Whether a transformers.js model has been downloaded (its config file is in the cache). */
export function isModelDownloaded(projectRoot: string, model: string): boolean {
  return existsSync(join(modelsDir(projectRoot), model, 'config.json'));
}

/** Whether every file of a speech model is present at its full size (the download checked its hash). */
export function isSpeechModelDownloaded(projectRoot: string, model: SpeechModel): boolean {
  return model.files.every((file) => {
    const path = speechModelFile(projectRoot, model, file.name);
    return existsSync(path) && statSync(path).size === file.bytes;
  });
}
