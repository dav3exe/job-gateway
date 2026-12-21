import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { change } from '@/lib/owner-change';
import { createWebsiteSourceSchema } from '@/schemas/website-store.schema';
import { createSource, listSources } from '@/services/website-sources.service';
import { listSourcesQuerySchema } from '@/shared/website.schema';

/** The account’s websites, newest first. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireCaller(request);
    const query = listSourcesQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return ok(await listSources(db, userId, query));
  } catch (error) {
    return fail(error, 'Listing websites');
  }
}

/** Adds a website. 409 when it is already there. */
export async function POST(request: Request) {
  try {
    const { userId, db, caller } = await requireCaller(request);
    const body = createWebsiteSourceSchema.parse(await readJson(request));
    return ok(await change(db, userId, { kind: 'site.add', url: body.url, body }, (tx) => createSource(tx, userId, body, caller), caller), 201);
  } catch (error) {
    return fail(error, 'Adding a website');
  }
}
