import { fail, ok, readJson, requireOwner } from '@/lib/api-response';
import { change } from '@/lib/owner-change';
import { instructionTargetParamSchema, updateInstructionsSchema } from '@/schemas/website-store.schema';
import { setInstructions } from '@/services/website-instructions.service';

/** Owner only. The general or website instructions. */
export async function PUT(request: Request, context: RouteContext<'/api/v1/instructions/[platform]'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { platform } = instructionTargetParamSchema.parse(await context.params);
    const body = updateInstructionsSchema.parse(await readJson(request));
    return ok(await change(db, userId, { kind: 'instructions', target: platform, body }, (tx) => setInstructions(tx, userId, platform, body.instructions, body.sendPolicy)));
  } catch (error) {
    return fail(error, 'Saving instructions');
  }
}
