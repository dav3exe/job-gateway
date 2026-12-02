import { z } from 'zod';

const logLevel = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

const envSchema = z.object({
  DATABASE_URL: z.string().startsWith('file:').default('file:./data/gateway.db'),
  AUTH_ENCRYPTION_KEY: z
    .string({ error: 'AUTH_ENCRYPTION_KEY is required (32 random bytes, base64). See .env.example.' })
    .refine((value) => Buffer.from(value, 'base64').length === 32, {
      error: 'AUTH_ENCRYPTION_KEY must be 32 bytes encoded as base64.',
    }),
  TARGET_GROUP_NAME: z.string().trim().default(''),
  SELF_MARKER: z.string().trim().min(1).default('testing 1 2 3'),
  SELF_SEED_FILE: z.string().trim().default(''),
  SYNC_FULL_HISTORY: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  API_KEY: z
    .string({ error: 'API_KEY is required (at least 32 characters). See .env.example.' })
    .min(32, { error: 'API_KEY must be at least 32 characters.' }),
  /** Optional second key for AI agents: read, and create or update jobs and sources. Must differ from API_KEY. */
  AGENT_API_KEY: z.union([z.literal('').transform(() => undefined), z.string().min(32, { error: 'AGENT_API_KEY must be at least 32 characters.' })]).optional(),
  HOST: z.string().trim().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  /** Must be "true" to bind anywhere other than this machine (loopback). */
  ALLOW_REMOTE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /** Pages of 50 older messages to request per job-source chat after connecting. 0 = off. */
  BACKFILL_PAGES: z.coerce.number().int().min(0).max(100).default(0),
  /** Where downloaded images and documents from monitored chats are kept. */
  MEDIA_DIR: z.string().trim().min(1).default('data/media'),
  MEDIA_MAX_MB: z.coerce.number().int().min(1).max(100).default(10),
  /** Local Tesseract OCR on downloaded images. */
  OCR_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Transcribe voice notes with local Whisper (needs npm run models:download once). */
  TRANSCRIPTION_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Meaning-based search with local MiniLM embeddings (needs npm run models:download once). */
  SEMANTIC_SEARCH_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Delete stored messages and media older than this many days (shortlisted/applied jobs are kept). 0 = keep forever. */
  RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).default(0),
  LOG_LEVEL: logLevel.default('info'),
  BAILEYS_LOG_LEVEL: logLevel.default('silent'),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup and stops the process with a clear message if anything is wrong. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
