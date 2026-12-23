import { z } from 'zod';

/** Empty text means "not filled in", so it is kept as null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Keep it under ${String(max)} characters.` })
    .transform((value) => value || null)
    .nullable();
const needed = (max: number, what: string) => z.string().trim().min(1, { error: `Enter ${what}.` }).max(max, { error: `Keep it under ${String(max)} characters.` });

const emailField = z
  .string()
  .trim()
  .max(320)
  .transform((value) => value || null)
  .nullable()
  .refine((value) => value === null || z.email().safeParse(value).success, { error: 'Enter an email address, like name@example.com.' });

const linkSchema = z.strictObject({ label: needed(60, 'what the link is'), url: needed(500, 'the link') });
const workSchema = z.strictObject({ role: needed(200, 'the job title'), company: text(200), dates: text(100), details: text(2_000) });
const educationSchema = z.strictObject({ title: needed(200, 'what you studied'), school: text(200), dates: text(100) });
const certificateSchema = z.strictObject({ name: needed(200, 'the name of the certificate'), details: text(300) });
const languageSchema = z.strictObject({ name: needed(80, 'the language'), level: text(80) });

/** Every field of the profile. A list is always sent and kept whole. */
const fields = {
  /** What the dashboard calls the owner: "Good morning, Sam." */
  callName: text(60),
  fullName: text(200),
  email: emailField,
  phone: text(60),
  location: text(200),
  links: z.array(linkSchema).max(10, { error: 'Keep it to 10 links or fewer.' }),
  about: text(2_000),
  work: z.array(workSchema).max(40, { error: 'Keep it to 40 jobs or fewer.' }),
  education: z.array(educationSchema).max(20, { error: 'Keep it to 20 or fewer.' }),
  skills: z.array(needed(100, 'the skill')).max(150, { error: 'Keep it to 150 skills or fewer.' }),
  certificates: z.array(certificateSchema).max(50, { error: 'Keep it to 50 or fewer.' }),
  languages: z.array(languageSchema).max(30, { error: 'Keep it to 30 or fewer.' }),
};

export const profileDataSchema = z.object(fields);
export type ProfileData = z.infer<typeof profileDataSchema>;
export type ProfileField = keyof ProfileData;
export const PROFILE_FIELDS = Object.keys(fields) as ProfileField[];

export const EMPTY_PROFILE: ProfileData = {
  callName: null, fullName: null, email: null, phone: null, location: null, links: [], about: null, work: [], education: [], skills: [], certificates: [], languages: [],
};

const ownerSaid = z.string().trim().min(1).max(500);
const agentName = z.string().trim().min(1).max(60);

/** PATCH /api/profile: only the fields to change. ownerSaid and agentName are for agents. */
export const updateProfileBodySchema = z
  .strictObject({ ...z.strictObject(fields).partial().shape, ownerSaid: ownerSaid.optional(), agentName: agentName.optional() })
  .refine((body) => PROFILE_FIELDS.some((field) => body[field] !== undefined), { error: 'Send at least one field to change.' });
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;

/** POST /api/profile/check: the owner says the profile is correct, on the page or to an agent. */
export const checkProfileBodySchema = z.strictObject({ ownerSaid: ownerSaid.optional() });

export const documentKindSchema = z.enum(['cv', 'cover_letter', 'certificate', 'reference', 'other']);
export type DocumentKind = z.infer<typeof documentKindSchema>;

/** The file itself is the request body; what it is comes with the address. */
export const addDocumentQuerySchema = z.object({ kind: documentKindSchema, fileName: z.string().trim().min(1).max(200) });
export const updateDocumentBodySchema = z.strictObject({ isMain: z.literal(true) });
