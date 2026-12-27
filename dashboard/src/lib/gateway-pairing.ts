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

/** Before accounts, one pairing per browser was kept here; it now belongs to the password-mode owner only. */
const LEGACY_KEY = 'job-gateway:pairing';
const KEY_PREFIX = 'job-gateway:pairing:';
/** Unfinished forms (lib/kept-form.ts), cleared with the pairings: signing out leaves nothing of the person's behind. */
export const KEPT_FORM_PREFIX = 'job-gateway:form:';
/** Fired in this tab when the pairing changes; other tabs hear the `storage` event. */
const CHANGE_EVENT = 'job-gateway:pairing-change';

/**
 * Whose pairing this tab uses: the session's subject (`owner`, or `user:<id>` with accounts), set by
 * PairingScope from the signed-in layout (`guest` on the sign-in page, below). Each subject has its own slot, so a second account signed in on
 * the same browser never uses the first one's gateway. Until it is set there is no pairing.
 */
let scope: string | null = null;

const storageKey = (): string | null => (scope ? KEY_PREFIX + scope : null);

/**
 * The sign-in page's scope (accounts): a visitor installs the app and pairs this browser before signing in, so
 * the pairing waits here until someone signs in. It cannot clash with a subject (`owner`, `user:<id>`).
 */
export const GUEST_SCOPE = 'guest';

/** Moves one stored slot to another unless the target already has one; the old slot is removed either way. */
function moveSlot(from: string, to: string | null): void {
  const value = window.localStorage.getItem(from);
  if (value === null) return;
  if (to && window.localStorage.getItem(to) === null) window.localStorage.setItem(to, value);
  window.localStorage.removeItem(from);
}

/**
 * Sets whose pairing to use. The old single slot moves to the owner; an account never inherits it. A pairing
 * made on the sign-in page goes to the first person who signs in on this browser afterwards, once (Tolu,
 * 15 Dec 2026: connect the gateway first, sign in after); a person who already has one keeps theirs.
 */
export function setPairingScope(next: string): void {
  if (typeof window === 'undefined' || scope === next) return;
  scope = next;
  try {
    moveSlot(LEGACY_KEY, next === 'owner' ? KEY_PREFIX + next : null);
    if (next !== GUEST_SCOPE) moveSlot(KEY_PREFIX + GUEST_SCOPE, KEY_PREFIX + next);
  } catch {
    // Storage refused (private mode, quota): the browser simply pairs again.
  }
}

/** Tells this tab's readers the pairing may have changed (after the scope was set during render). */
export function announcePairingChange(): void {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Removes every pairing and unfinished form kept in this browser, for signing out of an account on a shared computer. */
export function clearAllPairings(): void {
  if (typeof window === 'undefined') return;
  for (const key of Object.keys(window.localStorage)) {
    if (key === LEGACY_KEY || key.startsWith(KEY_PREFIX) || key.startsWith(KEPT_FORM_PREFIX)) window.localStorage.removeItem(key);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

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
  const key = storageKey();
  if (typeof window === 'undefined' || !key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = pairingSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function savePairing(pairing: Pairing): void {
  const key = storageKey();
  if (!key) throw new Error('No pairing scope set: there is no one to keep this pairing for.');
  window.localStorage.setItem(key, JSON.stringify(pairingSchema.parse(pairing)));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Forgets the secret, for example when the gateway no longer knows it (the browser was removed). */
export function clearPairing(): void {
  const key = storageKey();
  if (typeof window === 'undefined' || !key || window.localStorage.getItem(key) === null) return;
  window.localStorage.removeItem(key);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey()) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The stored secret's text, so the snapshot only changes when the pairing really does. */
const snapshot = (): string | null => {
  const key = storageKey();
  return typeof window === 'undefined' || !key ? null : window.localStorage.getItem(key);
};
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
