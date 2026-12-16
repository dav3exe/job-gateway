import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { checkWritingBodySchema } from '@/shared/website.schema';
import { checkWriting } from '@/shared/writing-checks';

/** The writing checks on a text, without saving anything. */
export async function POST(request: Request) {
  try {
    await requireCaller(request, 'record');
    const body = checkWritingBodySchema.parse(await readJson(request));
    return ok({ checks: checkWriting({ text: body.text, subject: body.subject ?? null, channel: body.channel }) });
  } catch (error) {
    return fail(error, 'Checking a text');
  }
}
