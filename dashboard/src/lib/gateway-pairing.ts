import { useSyncExternalStore } from 'react';
import { z } from 'zod';

/**
 * This browser's pairing with the gateway: the secret the gateway gave it when the owner typed the code
 * from the gateway's window (docs/plans/hosted-dashboard.md, "Pairing a browser with the gateway").
 *
 * It is kept in localStorage, against the usual rule of keeping secrets in httpOnly cookies: the gateway
 * runs on another origin (127.0.0.1:4100), so a cookie set by the dashboard never reaches it, and one set by
 * the gateway would be a third-party cookie the browser blocks. The plan's answers are no third-party scripts
 * on the dashboard, a strict CSP (H6), and removing the browser in the gateway's window, which stops the
 * secret at once.
 */

const STORAGE_KEY = 'job-gateway:pairing';
/** Fired in this tab when the pairing changes; other tabs hear the `storage` event. */
const CHANGE_EVENT = 'job-gateway:pairing-change';

export const pairingSchema = z.object({
  /** Every device secret starts with this prefix (src/services/pairing.service.ts). */
  secret: z.string().startsWith('jgd_').min(20),
  deviceId: z.string().min(1),
  name: z.string(),
  /** The gateway's own id (src/models/gateway-identity.model.ts); missing for pairings made before it existed. */
  gatewayId: z.string().min(1).optional(),
});
export type Pairing = z.infer<typeof pairingSchema>;

/** The stored pairing, or null when there is none or it does not parse (an older shape, an edited value). */
export function readPairing(): Pairing | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = pairingSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function savePairing(pairing: Pairing): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pairingSchema.parse(pairing)));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Forgets the secret, for example when the gateway no longer knows it (the browser was removed). */
export function clearPairing(): void {
  if (typeof window === 'undefined' || window.localStorage.getItem(STORAGE_KEY) === null) return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The stored secret's text, so the snapshot only changes when the pairing really does. */
const snapshot = (): string | null => (typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY));
/** On the server, and while hydrating, the pairing is not known yet. */
const serverSnapshot = (): undefined => undefined;

/**
 * Whether this browser is paired: undefined until it is known (server render and hydration, where
 * localStorage cannot be read without a mismatch), then the device id or null.
 */
export function usePairedDevice(): string | null | undefined {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, snapshot, serverSnapshot);
  if (raw === undefined) return undefined;
  return raw === null ? null : (readPairing()?.deviceId ?? null);
}
