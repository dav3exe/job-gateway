import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadModels, modelsPresent } from '../../src/lib/model-download.js';
import { isSemanticSearchSupported, MODELS, modelsDir, SPEECH_MODELS } from '../../src/lib/models.js';

describe('isSemanticSearchSupported', () => {
  it.each([
    ['win32', 'x64'],
    ['win32', 'arm64'],
    ['linux', 'x64'],
    ['linux', 'arm64'],
    ['darwin', 'arm64'],
  ])('is on for %s %s', (platform, arch) => {
    expect(isSemanticSearchSupported(platform, arch)).toBe(true);
  });

  it.each([
    ['darwin', 'x64'],
    ['win32', 'ia32'],
    ['freebsd', 'x64'],
  ])('is off for %s %s, which has no onnxruntime-node build', (platform, arch) => {
    expect(isSemanticSearchSupported(platform, arch)).toBe(false);
  });
});

describe('local models on this computer', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wag-models-'));
    const dir = join(modelsDir(root), MODELS.embeddings);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{}');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  const on = (platform: string, arch: string) => {
    vi.stubGlobal('process', { ...process, platform, arch });
  };

  it('reports the search model where it can run', () => {
    on('win32', 'x64');
    expect(modelsPresent(root)).toEqual({ search: true, searchSupported: true, speech: false });
  });

  it('reports search as unsupported on an Intel Mac, even with the model on disk', () => {
    on('darwin', 'x64');
    expect(modelsPresent(root)).toEqual({ search: false, searchSupported: false, speech: false });
  });

  it('skips the search model on an Intel Mac and goes straight to the speech models', async () => {
    on('darwin', 'x64');
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(null, { status: 404 }));
    });

    await expect(downloadModels(root)).rejects.toThrow(`Download failed (404): ${SPEECH_MODELS.parakeet.folder}`);
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain(SPEECH_MODELS.parakeet.repo);
  });
});
