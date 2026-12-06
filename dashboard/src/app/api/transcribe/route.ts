import { gateway } from '@/lib/gateway';
import { errorResponse, unauthorized } from '@/lib/route-auth';

/** About 90 seconds of 16 kHz mono 16-bit audio; the gateway enforces the same limit. */
const MAX_BYTES = 3 * 1_048_576;

/**
 * Dictation for the instructions box: passes the recorded audio to the gateway, which turns it into
 * text with its local Whisper model. The browser never needs the gateway key, and audio stays on this computer.
 */
export async function POST(request: Request) {
  const denied = await unauthorized();
  if (denied) return denied;
  if (request.headers.get('content-type') !== 'application/octet-stream') {
    return Response.json({ message: 'Send the audio as application/octet-stream.', code: 'VALIDATION_ERROR' }, { status: 400 });
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BYTES) {
    return Response.json({ message: 'That recording is too long. Keep it under about 90 seconds.', code: 'VALIDATION_ERROR' }, { status: 413 });
  }
  const audio = await request.arrayBuffer();
  if (audio.byteLength > MAX_BYTES) {
    return Response.json({ message: 'That recording is too long. Keep it under about 90 seconds.', code: 'VALIDATION_ERROR' }, { status: 413 });
  }
  try {
    return Response.json({ data: { text: await gateway.transcribe(audio) } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, 'Could not transcribe that recording.');
  }
}
