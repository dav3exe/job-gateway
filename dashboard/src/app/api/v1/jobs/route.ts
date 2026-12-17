import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { reportJob } from '@/lib/owner-change';
import { refuseOnCopy } from '@/services/website-changes.service';
import { createWebsiteJobSchema, listWebsiteJobsSchema } from '@/schemas/website-store.schema';
import { listJobs } from '@/services/website-jobs.service';

/** The account’s website jobs, newest first. */
export async function GET(request: Request) {
  try {
    const { userId, db, approvedAfter } = await requireCaller(request);
    const query = listWebsiteJobsSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return ok(await listJobs(db, userId, query, approvedAfter));
  } catch (error) {
    return fail(error, 'Listing website jobs');
  }
}

/** 201 with the new job, or 200 with the stored one when this listing was already reported. */
export async function POST(request: Request) {
  try {
    const { userId, db, caller } = await requireCaller(request);
    const body = createWebsiteJobSchema.parse(await readJson(request));
    if (caller === 'owner') await refuseOnCopy(db, userId);
    const { job, created } = await reportJob(db, userId, body, caller);
    return ok(job, created ? 201 : 200);
  } catch (error) {
    return fail(error, 'Saving a website job');
  }
}
