import { fail, ok, requireAccount } from '@/lib/api-response';
import { skillSlugParamSchema } from '@/schemas/skill.schema';
import { publishedSkillPackage } from '@/services/skill.service';

/**
 * One published skill with its files, for a signed-in owner's browser to offer to their own gateway (S2). Session
 * only, like the list: agents get a skill through their owner's gateway, never from here.
 */
export async function GET(_request: Request, context: RouteContext<'/api/skills/[slug]'>) {
  try {
    const { db } = await requireAccount();
    const { slug } = skillSlugParamSchema.parse(await context.params);
    return ok(await publishedSkillPackage(db, slug));
  } catch (error) {
    return fail(error, 'Reading a skill');
  }
}
