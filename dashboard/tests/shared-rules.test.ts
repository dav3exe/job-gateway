import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, it } from 'vitest';
import { copyOf, SHARED } from '../scripts/copy-shared.mjs';
import { updateSourceBodySchema } from '@/shared/website.schema';

it('the hosted site has the gateway’s own rules: run npm run copy-shared after changing one', () => {
  for (const file of SHARED) {
    const { path, text } = copyOf(file);
    expect(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), file).toBe(text);
  }
  expect(readdirSync(join(import.meta.dirname, '..', 'src', 'shared')).sort()).toEqual(SHARED.map((file) => basename(file)).sort());
});

it('the copies work here: a site’s update is checked by the gateway’s schema', () => {
  expect(updateSourceBodySchema.safeParse({ sweepEveryHours: 12 }).success).toBe(true);
  expect(updateSourceBodySchema.safeParse({ sweepEveryHours: 5 }).success).toBe(false);
  expect(updateSourceBodySchema.safeParse({}).success).toBe(false);
});
