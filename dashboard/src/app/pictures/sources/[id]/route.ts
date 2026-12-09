import { pictureResponse } from '@/lib/picture-route';

/** A job website's logo for the signed-in owner; 404 when it has none (the page then shows the globe). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return pictureResponse('sources', id);
}
