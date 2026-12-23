import { z } from 'zod';

/** The owner's profile, as the gateway sends it; mirrors src/schemas/profile.schema.ts there. */
const text = z.string().nullable();
export const profileDataSchema = z.object({
  callName: text,
  fullName: text,
  email: text,
  phone: text,
  location: text,
  links: z.array(z.object({ label: z.string(), url: z.string() })),
  about: text,
  work: z.array(z.object({ role: z.string(), company: text, dates: text, details: text })),
  education: z.array(z.object({ title: z.string(), school: text, dates: text })),
  skills: z.array(z.string()),
  certificates: z.array(z.object({ name: z.string(), details: text })),
  languages: z.array(z.object({ name: z.string(), level: text })),
});
export type ProfileData = z.infer<typeof profileDataSchema>;

export const documentKindSchema = z.enum(['cv', 'cover_letter', 'certificate', 'reference', 'other']);
export type DocumentKind = z.infer<typeof documentKindSchema>;
const profileDocumentSchema = z.object({
  id: z.string(),
  kind: documentKindSchema.catch('other'),
  fileName: z.string(),
  bytes: z.number(),
  isMain: z.boolean(),
  createdAt: z.string(),
});
export type ProfileDocument = z.infer<typeof profileDocumentSchema>;

export const profileSchema = z.object({
  profile: profileDataSchema,
  documents: z.array(profileDocumentSchema),
  /** What it still needs before the setup step is done; experience is a CV or one past job. */
  missing: z.array(z.enum(['fullName', 'email', 'experience'])),
  needsCheck: z.boolean(),
  done: z.boolean(),
});
export type Profile = z.infer<typeof profileSchema>;

export const profileChangesSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      field: z.string(),
      before: z.unknown(),
      after: z.unknown(),
      ownerSaid: text,
      agentName: text,
      at: z.string(),
      undone: z.boolean(),
    }),
  ),
});
export type ProfileChange = z.infer<typeof profileChangesSchema>['items'][number];

const line = (max: number) => z.string().trim().max(max, { error: `Keep it under ${String(max)} characters.` });

/** The contact form. Empty fields are fine: everything here is optional. */
export const contactFormSchema = z.object({
  callName: line(60),
  fullName: line(200),
  email: line(320).refine((value) => value === '' || z.email().safeParse(value).success, { error: 'Enter an email address, like name@example.com.' }),
  phone: line(60),
  location: line(200),
  linkedin: line(500),
  website: line(500),
  /** Any other links. */
  links: z
    .array(z.object({ label: line(60), url: line(500) }))
    .max(8)
    .superRefine((links, context) => {
      links.forEach((link, index) => {
        if (link.url && !link.label) context.addIssue({ code: 'custom', path: [index, 'label'], message: 'Say what this link is, like Portfolio.' });
        if (link.label && !link.url) context.addIssue({ code: 'custom', path: [index, 'url'], message: 'Enter the link.' });
      });
    }),
});
export type ContactFormInput = z.infer<typeof contactFormSchema>;
