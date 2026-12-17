import type { SavedGatewayDto } from '@/schemas/account.schema';

/**
 * Where the pages read from (M1-3 and M1-4 in docs/plans/mobile.md):
 * - gateway: this browser is paired and its gateway answers (or has not been found silent yet);
 * - hosted: the account has no gateway, so website jobs come from our server;
 * - copy: the account's gateway keeps a copy of its website jobs on our server, and this browser cannot read the
 *   gateway itself: a phone, or a paired browser while the gateway does not answer;
 * - off: this browser's gateway does not answer, and there is no copy to show instead;
 * - connect: the account has a gateway this browser cannot read, and no copy. Its website jobs are on it, so showing
 *   (or filling) an empty list here would start a second one;
 * - unknown: not settled yet, so nothing is asked of either; failed: the account's gateways could not be read.
 */
export type DataSource = 'gateway' | 'hosted' | 'copy' | 'off' | 'connect' | 'unknown' | 'failed';

/** Website jobs read from our server, whether they are the only ones or a gateway's copy. */
export const onOurServer = (source: DataSource): boolean => source === 'hosted' || source === 'copy';

/** What the settled source depends on. */
interface Situation {
  /** The gateway this browser is paired with; null when it is not, undefined while that is not known. */
  device: string | null | undefined;
  accounts: boolean;
  /** Whether the paired gateway answers; undefined until it was asked. */
  answering: boolean | undefined;
  /** The account's gateways, once read. */
  gateways: SavedGatewayDto[] | undefined;
  failed: boolean;
}

/** When the account's copy was last in step with its gateway; null without a copy, or while its first sync runs. */
export const copySyncedAt = (gateways: SavedGatewayDto[] | undefined): string | null => gateways?.find((gateway) => gateway.copy?.syncedAt)?.copy?.syncedAt ?? null;

export function settledSource({ device, accounts, answering, gateways, failed }: Situation): DataSource {
  if (device === undefined) return 'unknown';
  if (device) {
    if (answering !== false) return 'gateway';
    if (accounts && !gateways && !failed) return 'unknown';
    return copySyncedAt(gateways) ? 'copy' : 'off';
  }
  if (!accounts) return 'connect';
  if (!gateways) return failed ? 'failed' : 'unknown';
  if (gateways.length === 0) return 'hosted';
  return copySyncedAt(gateways) ? 'copy' : 'connect';
}
