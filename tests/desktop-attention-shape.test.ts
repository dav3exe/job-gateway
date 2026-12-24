import { describe, expectTypeOf, it } from 'vitest';
import type { Attention } from '../desktop/src/shared/types.js';
import type { AttentionDto } from '../src/services/attention.service.js';

describe('what the desktop app reads from GET /api/attention', () => {
  it('is exactly what the gateway sends', () => {
    expectTypeOf<Attention>().toEqualTypeOf<AttentionDto>();
  });
});
