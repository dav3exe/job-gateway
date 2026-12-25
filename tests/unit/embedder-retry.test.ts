import { describe, expect, it, vi } from 'vitest';
import { loadTransformers } from '../../src/lib/models.js';
import { createMiniLmEmbedder } from '../../src/services/embedding.service.js';

vi.mock('../../src/lib/models.js', { spy: true });

/** Stand-in for the MiniLM pipeline: a two-number vector per text. */
const fakeExtractor = Object.assign(
  (texts: string[]) => Promise.resolve({ dims: [texts.length, 2], data: new Float32Array(texts.flatMap(() => [1, 0])) }),
  { dispose: () => Promise.resolve() },
);

describe('createMiniLmEmbedder', () => {
  it('tries to load the model again on the next call after a load fails', async () => {
    vi.mocked(loadTransformers)
      .mockRejectedValueOnce(new Error('Model files missing'))
      .mockResolvedValueOnce({ pipeline: () => Promise.resolve(fakeExtractor) } as unknown as Awaited<ReturnType<typeof loadTransformers>>);
    const embedder = createMiniLmEmbedder();

    await expect(embedder.embed(['Hiring a backend engineer'])).rejects.toThrow('Model files missing');
    const vectors = await embedder.embed(['Hiring a backend engineer']);

    expect(vectors.map((vector) => Array.from(vector))).toEqual([[1, 0]]);
    expect(loadTransformers).toHaveBeenCalledTimes(2);
  });
});
