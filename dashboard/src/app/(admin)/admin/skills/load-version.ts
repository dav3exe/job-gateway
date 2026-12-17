import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { versionIdSchema } from '@/schemas/skill.schema';
import { getVersion } from '@/services/skill.service';

/** The version in the address, for admins only; 404 when there is none. Read once per request. */
export const loadVersion = cache(async (id: string) => {
  await requireAdmin();
  const version = versionIdSchema.safeParse(id).success ? await getVersion(db(databaseUrl()), id) : null;
  if (!version) notFound();
  return version;
});
