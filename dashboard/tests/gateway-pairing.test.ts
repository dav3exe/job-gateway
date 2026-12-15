import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A plain localStorage and window for node; each test loads the module fresh, so its scope starts unset. */
function stubWindow(): Map<string, string> {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  vi.stubGlobal('window', { localStorage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined });
  return store;
}

const pairing = (deviceId: string) => JSON.stringify({ secret: `jgd_${'x'.repeat(24)}`, deviceId, name: 'Chrome on Windows' });

describe('pairing made before sign-in (guest slot)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('goes to the first account that signs in, and only once', async () => {
    const store = stubWindow();
    const pairingLib = await import('@/lib/gateway-pairing');
    pairingLib.setPairingScope(pairingLib.GUEST_SCOPE);
    pairingLib.savePairing(JSON.parse(pairing('guest-device')));

    pairingLib.setPairingScope('user:a');
    expect(pairingLib.readPairing()?.deviceId).toBe('guest-device');
    expect(store.has('job-gateway:pairing:guest')).toBe(false);

    pairingLib.setPairingScope('user:b');
    expect(pairingLib.readPairing()).toBeNull();
  });

  it('never replaces a pairing the account already has', async () => {
    const store = stubWindow();
    store.set('job-gateway:pairing:user:a', pairing('own-device'));
    store.set('job-gateway:pairing:guest', pairing('guest-device'));
    const pairingLib = await import('@/lib/gateway-pairing');

    pairingLib.setPairingScope('user:a');
    expect(pairingLib.readPairing()?.deviceId).toBe('own-device');
    expect(store.has('job-gateway:pairing:guest')).toBe(false);
  });

  it('stays in the guest slot while nobody has signed in', async () => {
    const store = stubWindow();
    store.set('job-gateway:pairing:guest', pairing('guest-device'));
    const pairingLib = await import('@/lib/gateway-pairing');

    pairingLib.setPairingScope(pairingLib.GUEST_SCOPE);
    expect(pairingLib.readPairing()?.deviceId).toBe('guest-device');
  });
});
