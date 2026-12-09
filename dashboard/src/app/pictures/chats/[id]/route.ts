import { pictureResponse } from '@/lib/picture-route';

/** A watched chat's picture for the signed-in owner; 404 when it has none (the page then shows the app's icon). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return pictureResponse('chats', id);
}
