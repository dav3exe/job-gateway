import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, notFound, sendError } from '../lib/errors.js';
import { completeDictationBodySchema, createDictationBodySchema, dictationParamSchema } from '../schemas/api.schema.js';
import type { DictationQueueService } from '../services/dictation-queue.service.js';
import { pcm16ToFloat32, type SpeechToText } from '../services/transcription.service.js';

/** 16 kHz mono 16-bit audio: 32,000 bytes per second. Under a quarter of a second is not speech. */
const MIN_BYTES = 8_000;

export function createDictationController(speech: SpeechToText | undefined, queue: DictationQueueService, logger: Logger) {
  return {
    /**
     * Owner key only (checked by the route). Body: raw 16 kHz mono 16-bit little-endian PCM
     * (application/octet-stream). Transcribed by the local Parakeet model; the audio is not stored.
     */
    transcribe: async (req: Request, res: Response): Promise<void> => {
      try {
        if (!speech) throw new AppError(503, 'FEATURE_UNAVAILABLE', 'Voice transcription is off on the gateway (TRANSCRIPTION_ENABLED).');
        const body: unknown = req.body;
        if (!Buffer.isBuffer(body) || body.length < MIN_BYTES || body.length % 2 !== 0) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Send at least a quarter of a second of 16 kHz mono 16-bit audio as application/octet-stream.');
        }
        const text = await speech.transcribePcm(pcm16ToFloat32(body));
        res.json({ data: { text } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner key only. Body: { text, subject? }. Queues the raw dictated text for the agent to tidy. */
    create: (req: Request, res: Response): void => {
      try {
        const { text, subject } = createDictationBodySchema.parse(req.body);
        const dictation = queue.add(text, subject);
        if (!dictation) throw new AppError(503, 'BUSY', 'Too many dictations are waiting for the agent. Is the agent running?');
        res.status(201).json({ data: dictation });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner key only. The dashboard asks whether the agent has tidied it yet. */
    get: (req: Request, res: Response): void => {
      try {
        const { id } = dictationParamSchema.parse(req.params);
        const dictation = queue.get(id);
        if (!dictation) throw notFound('Dictation');
        res.json({ data: dictation });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Either key. Dictations waiting to be tidied, oldest first. */
    listPending: (_req: Request, res: Response): void => {
      try {
        res.json({ data: queue.pending() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Either key (the agent). Body: { text }: the tidied version. */
    complete: (req: Request, res: Response): void => {
      try {
        const { id } = dictationParamSchema.parse(req.params);
        const { text } = completeDictationBodySchema.parse(req.body);
        const dictation = queue.complete(id, text);
        if (!dictation) throw notFound('Dictation');
        res.json({ data: dictation });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
