import { z } from 'zod';

const logLevel = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

/** An exact web origin: https anywhere, or http on this machine (a local dashboard during development). */
export function isDashboardOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.origin !== value) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname));
}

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
  /**
   * Web origins allowed to call the API from a browser, comma separated: the hosted dashboard, for example
   * https://app.example.com. Exact origins only (scheme, host and port, no path). Empty: no website may.
   */
  DASHBOARD_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((item) => item.trim()).filter((item) => item.length > 0))
    .pipe(z.array(z.string().refine(isDashboardOrigin, { error: 'DASHBOARD_ORIGINS takes exact origins such as https://app.example.com: https, or http only for 127.0.0.1 or localhost, with no path.' }))),
  /**
   * The website whose signed-in accounts this gateway's agent works for, for example https://app.example.com. Set by
   * the desktop app: the agent key is then refused until the owner signs in there. Empty (running from the code): no
   * account is needed.
   */
  ACCOUNT_LINK_URL: z
    .string()
    .trim()
    .default('')
    .refine((value) => value === '' || isDashboardOrigin(value), { error: 'ACCOUNT_LINK_URL takes an exact origin such as https://app.example.com, with no path.' }),
  /**
   * The website whose notices from the Job Gateway team are passed on to the agent, read every half hour. Only its
   * public list is read: nothing about this gateway or its owner is sent. Empty: no notices, and the website is never asked.
   */
  NOTICES_URL: z
    .string()
    .trim()
    .default('https://job-gateway-one.vercel.app')
    .refine((value) => value === '' || isDashboardOrigin(value), { error: 'NOTICES_URL takes an exact origin such as https://app.example.com, with no path.' }),
  /** Pages of 50 older messages to request per job-source chat after connecting. 0 = off. */
  BACKFILL_PAGES: z.coerce.number().int().min(0).max(100).default(0),
  /** Where downloaded images and documents from monitored chats are kept. */
  MEDIA_DIR: z.string().trim().min(1).default('data/media'),
  MEDIA_MAX_MB: z.coerce.number().int().min(1).max(100).default(10),
  /** Local Tesseract OCR on downloaded images. */
  OCR_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Transcribe voice notes and dictation with local Parakeet, with a language check on voice notes (needs npm run models:download once). */
  TRANSCRIPTION_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Meaning-based search with local MiniLM embeddings (needs npm run models:download once). */
  SEMANTIC_SEARCH_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Delete stored messages and media older than this many days (shortlisted/applied jobs are kept). 0 = keep forever. */
  RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).default(0),
  /** Read WhatsApp (link this computer as a device with a QR code). false: run on Telegram, alert emails and job sites alone. */
  WHATSAPP_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** Read Telegram groups and channels too (log in once with npm run telegram:login). */
  TELEGRAM_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /** From https://my.telegram.org, API development tools. Needed when TELEGRAM_ENABLED is true. */
  TELEGRAM_API_ID: z.union([z.literal('').transform(() => undefined), z.coerce.number().int().positive()]).optional(),
  TELEGRAM_API_HASH: z.union([z.literal('').transform(() => undefined), z.string().regex(/^[a-f0-9]{32}$/, { error: 'TELEGRAM_API_HASH is 32 hex characters.' })]).optional(),
  /** Read LinkedIn and Indeed job alert emails over IMAP (an app password, not your normal password). */
  EMAIL_ALERTS_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  EMAIL_IMAP_HOST: z.string().trim().default('imap.gmail.com'),
  EMAIL_IMAP_PORT: z.coerce.number().int().min(1).max(65_535).default(993),
  EMAIL_IMAP_USER: z.string().trim().default(''),
  EMAIL_IMAP_PASSWORD: z.string().default(''),
  /** Comma-separated alert senders. Only their emails are read. */
  EMAIL_ALERT_SENDERS: z
    .string()
    .default('jobalerts-noreply@linkedin.com,jobs-listings@linkedin.com,alert@indeed.com')
    .transform((value) => value.split(',').map((sender) => sender.trim()).filter(Boolean)),
  EMAIL_CHECK_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  LOG_LEVEL: logLevel.default('info'),
  /** pretty: readable lines with local time (default). json: raw pino JSON, for log tools. */
  LOG_FORMAT: z.enum(['pretty', 'json']).default('pretty'),
  BAILEYS_LOG_LEVEL: logLevel.default('silent'),
}).refine((env) => env.AGENT_API_KEY !== env.API_KEY, {
  // The key says who is calling: with one key for both, an agent would have the owner's rights.
  path: ['AGENT_API_KEY'],
  error: 'AGENT_API_KEY must differ from API_KEY. Generate a new one for the agent; see .env.example.',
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
