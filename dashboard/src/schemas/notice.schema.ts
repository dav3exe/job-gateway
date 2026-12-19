import { z } from 'zod';
import { line, words } from './skill.schema';

/** How long agents and owners see a notice, unless an admin withdraws it first. */
export const NOTICE_DAYS = { week: 7, month: 30, always: null } as const;
export const NOTICE_LENGTHS = ['week', 'month', 'always'] as const;
export const NOTICE_LENGTH_LABEL: Record<(typeof NOTICE_LENGTHS)[number], string> = {
  week: 'One week',
  month: 'One month',
  always: 'Until you withdraw it',
};

/** A notice to every connected agent, as an admin writes it (A2). Plain text. */
export const noticeFormSchema = z.object({
  title: line(100).min(1, 'Give the notice a title.'),
  body: words(1000).min(1, 'Write what agents and owners should know.'),
  length: z.enum(NOTICE_LENGTHS),
});
export type NoticeForm = z.infer<typeof noticeFormSchema>;

export const EMPTY_NOTICE: NoticeForm = { title: '', body: '', length: 'month' };
export const noticeIdSchema = z.uuid();
