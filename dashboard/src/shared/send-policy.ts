// Copied from src/lib/send-policy.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * Whether the agent may send applications and messages itself ("send") or must draft them for the
 * owner to approve ("draft"). Each level can set it or leave it null to follow the level above:
 * a chat or website, then its platform, then general, then draft.
 */
export type SendPolicy = 'draft' | 'send';
export type PolicyPlatform = 'whatsapp' | 'telegram' | 'web' | 'email';

/** What the agent does when no level says: draft and let the owner approve. */
export const DEFAULT_SEND_POLICY: SendPolicy = 'draft';

const PLATFORMS: PolicyPlatform[] = ['whatsapp', 'telegram', 'web', 'email'];

/** Values come from validated writes; anything else in the column is treated as unset. */
export function asPolicy(value: string | null | undefined): SendPolicy | null {
  return value === 'draft' || value === 'send' ? value : null;
}

/** The general and per-platform settings, already resolved, so one row lookup per job is enough. */
export interface SendPolicyTable {
  general: SendPolicy;
  platforms: Record<PolicyPlatform, SendPolicy>;
}

/** Builds the table from the PlatformSetting rows ("general" and the four platforms). */
export function sendPolicyTable(rows: { platform: string; sendPolicy: string | null }[]): SendPolicyTable {
  const own = new Map(rows.map((row) => [row.platform, asPolicy(row.sendPolicy)]));
  const general = own.get('general') ?? DEFAULT_SEND_POLICY;
  const platforms = Object.fromEntries(PLATFORMS.map((platform) => [platform, own.get(platform) ?? general])) as Record<PolicyPlatform, SendPolicy>;
  return { general, platforms };
}

/** The setting that applies to something on this platform with its own (chat or website) setting. */
export function resolveSendPolicy(table: SendPolicyTable, platform: PolicyPlatform, own: string | null | undefined): SendPolicy {
  return asPolicy(own) ?? table.platforms[platform];
}
