import { gateway } from '@/lib/gateway';
import { errorResponse, unauthorized } from '@/lib/route-auth';

/** Whether the agent has tidied a dictation yet, and its text when it has. */
export async function GET(_request: Request, { params }: RouteContext<'/api/dictation/[id]'>) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ message: 'Dictation not found.', code: 'NOT_FOUND' }, { status: 404 });
  try {
    return Response.json({ data: await gateway.dictation(id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, 'Could not check on that dictation.');
  }
}
