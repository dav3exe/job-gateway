// Copied from src/lib/capture-rules.ts by scripts/copy-shared.mjs. Edit it there.
import type { CaptureField, CaptureStage } from './website.schema';

/**
 * Labels of fields that must never be recorded. Agents are told never to fill them in; a capture holding one
 * is refused as a whole, so the agent sends it again without them.
 */
const SECRET_LABEL = /\b(?:pass(?:word|code|phrase)?|pin|cvv|cvc|security code|card number|credit card|debit card|iban|routing|sort code|ssn|social security|national insurance|nin|bvn|passport (?:no|number)|tax id)\b/iu;

/** Which draft states each stage can be attached in. */
const STAGE_STATUSES: Record<CaptureStage, readonly string[]> = {
  // The filled form, for the owner to approve first (pending) or as the record of what the agent sent (sent).
  before_submit: ['pending', 'sent'],
  // The page after submitting: only once the owner approved, or the agent sent it itself.
  after_submit: ['approved', 'sent'],
};

/** Why these fields cannot be recorded, or null when they can. */
export function secretFieldMessage(fields: readonly CaptureField[]): string | null {
  const secret = fields.filter((field) => SECRET_LABEL.test(field.label)).map((field) => `"${field.label}"`);
  if (secret.length === 0) return null;
  return `Never record passwords, card or bank numbers or ID numbers: remove ${secret.join(', ')} and send it again. If the form needs them, stop and ask the owner.`;
}

/** Why a draft in this state cannot take this stage, or null when it can. */
export function stageMismatchMessage(stage: CaptureStage, draftStatus: string): string | null {
  if (STAGE_STATUSES[stage].includes(draftStatus)) return null;
  const why =
    stage === 'before_submit'
      ? 'The filled form can be attached to a draft waiting for the owner or one already sent. If you changed the form after approval, do not submit it: save the draft again and attach the new form.'
      : 'The page after submitting can be attached only once the owner approved the draft, or you sent it yourself.';
  return `A draft that is ${draftStatus.replace('_', ' ')} cannot take ${stage}. ${why}`;
}
