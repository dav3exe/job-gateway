import { z } from 'zod';
import { mailServerFor } from '@/shared/mail-servers';

/**
 * The inbox forms. Field names match the gateway's /api/email-accounts body (address, password,
 * senders, host, port); senders are typed one per line and sent as a list, and the port is kept as text
 * here so an empty field is an error, never a silent 0. The gateway checks everything again.
 */

export const isEmail = (value: string) => z.email().safeParse(value.trim()).success;

/** Sender addresses from the box: one per line (commas and spaces also split), lower-case, no repeats. */
export function toSenderList(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((sender) => sender.trim().toLowerCase()).filter(Boolean))];
}

const sendersField = z
  .string()
  .max(5000, { error: 'That list is too long.' })
  .refine((text) => toSenderList(text).length > 0, { error: 'Add at least one sender, like jobalerts-noreply@linkedin.com.' })
  .refine((text) => toSenderList(text).every(isEmail), { error: 'Put one sender address per line, like jobalerts-noreply@linkedin.com.' })
  .refine((text) => toSenderList(text).length <= 30, { error: 'Keep it to 30 senders or fewer.' });

const hostField = z
  .string()
  .trim()
  .min(1, { error: 'Enter the mail server, like imap.gmail.com.' })
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i, { error: 'Enter a mail server name, like imap.gmail.com.' });

const portField = z
  .string()
  .trim()
  .regex(/^\d{1,5}$/, { error: 'Enter the port as a number, like 993.' })
  .refine((value) => Number(value) >= 1 && Number(value) <= 65_535, { error: 'Ports go from 1 to 65535.' });

/** Checks the server and port only when their fields are showing; issues land on those fields. */
function checkServer(values: { host: string; port: string }, context: z.RefinementCtx): void {
  for (const [field, schema] of [['host', hostField], ['port', portField]] as const) {
    const result = schema.safeParse(values[field]);
    if (!result.success) context.addIssue({ code: 'custom', path: [field], message: result.error.issues[0]?.message ?? 'Check this field.' });
  }
}

/**
 * Whether the server and port fields show: the person opened them (Change), or the address is complete
 * but not a provider the gateway knows. Otherwise the server comes from the address.
 */
export function showsServerFields(address: string, customServer: boolean): boolean {
  return customServer || (isEmail(address) && mailServerFor(address) === null);
}

export const addEmailInboxFormSchema = z
  .object({
    address: z.string().trim().min(1, { error: 'Enter the email address of the inbox.' }).max(254).refine(isEmail, { error: 'Enter an email address, like you@gmail.com.' }),
    password: z.string().min(1, { error: 'Paste the app password.' }).max(200, { error: 'That password is too long.' }),
    /** What the inbox is for: job alerts, replies to applications, or both. */
    use: z.object({ alerts: z.boolean(), replies: z.boolean(), unnamed: z.boolean().optional() }).refine((use) => use.alerts || use.replies, { error: 'Choose at least one.' }),
    senders: z.string(),
    customServer: z.boolean(),
    host: z.string(),
    port: z.string(),
  })
  .superRefine((values, context) => {
    // Senders matter only for job alerts; their box is hidden without them.
    const senders = values.use.alerts ? sendersField.safeParse(values.senders) : null;
    if (senders && !senders.success) context.addIssue({ code: 'custom', path: ['senders'], message: senders.error.issues[0]?.message ?? 'Check this field.' });
    if (showsServerFields(values.address, values.customServer)) checkServer(values, context);
  });
export type AddEmailInboxFormInput = z.infer<typeof addEmailInboxFormSchema>;

/**
 * Editing keeps the address (remove and add to change it). An empty password keeps the saved one. With
 * customServer false the saved server stays as it is (it is the one known for the address).
 */
export const editEmailInboxFormSchema = z
  .object({
    password: z.string().max(200, { error: 'That password is too long.' }),
    senders: sendersField,
    customServer: z.boolean(),
    host: z.string(),
    port: z.string(),
  })
  .superRefine((values, context) => {
    if (values.customServer) checkServer(values, context);
  });
export type EditEmailInboxFormInput = z.infer<typeof editEmailInboxFormSchema>;

/** A field error goes on its field; anything else is shown for the whole form. */
export type EmailInboxFormResult<T> = { ok: true; message: string } | { ok: false; message: string; field?: keyof T };

/** What the server fields start with when someone opens them for an address the gateway does not know. */
export const BLANK_SERVER = { host: '', port: '993' } as const;
