'use client';

import { useCallback, useEffect, useState } from 'react';
import { browserGateway } from '@/lib/gateway-browser';
import { readPairing } from '@/lib/gateway-pairing';
import { removeBrowserPush, saveBrowserPush } from '@/lib/hosted-client';

/**
 * Notifications on this phone or computer (Web Push, M1-5).
 * - `needs-home-screen`: an iPhone or iPad in Safari. Apple allows notifications only once the site is added to the
 *   Home Screen and opened from there.
 * - `unsupported`: this browser has no push at all.
 * - `blocked`: the owner said no before; only the browser's site settings can undo it.
 * - `off` / `on`: whether this browser is signed up for this account's notifications.
 */
export type PushState = 'checking' | 'needs-home-screen' | 'unsupported' | 'blocked' | 'off' | 'on';

const SW_PATH = '/sw.js';

export function isAppleMobile(): boolean {
  // iPadOS asks for desktop sites and calls itself a Mac; a Mac with a touch screen does not exist.
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

const hasPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The server's VAPID public key (base64url) as the bytes PushManager wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Tells this computer's gateway, when this browser is paired with one, whether the website's notifications show here,
 * so the desktop app does not say the same thing twice. An older gateway has no such route; nothing is lost.
 */
async function tellGateway(on: boolean): Promise<void> {
  if (readPairing()) await browserGateway.setBrowserPush(on).catch(() => undefined);
}

/** Once per visit, for a browser paired after its notifications were turned on. */
export function useTellGateway(paired: boolean): void {
  useEffect(() => {
    if (!paired || !hasPush()) return;
    void currentSubscription()
      .then((subscription) => tellGateway(subscription !== null && Notification.permission === 'granted'))
      .catch(() => undefined);
  }, [paired]);
}

/** Where this browser stands now. A browser already signed up is told to the server again: it forgets browsers the
 * push service dropped, and this one may have moved to another account. */
async function readPushState(publicKey: string | null): Promise<PushState> {
  if (!hasPush()) return isAppleMobile() && !isStandalone() ? 'needs-home-screen' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const subscription = await currentSubscription();
  if (subscription && publicKey) await saveBrowserPush(subscription.toJSON()).catch(() => undefined);
  return subscription ? 'on' : 'off';
}

export function usePush(publicKey: string | null): { state: PushState; turnOn: () => Promise<void>; turnOff: () => Promise<void> } {
  const [state, setState] = useState<PushState>('checking');

  useEffect(() => {
    let live = true;
    void readPushState(publicKey).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [publicKey]);

  /** Must run from a tap: browsers only ask for permission after one. */
  const turnOn = useCallback(async () => {
    if (!publicKey) return;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState(permission === 'denied' ? 'blocked' : 'off');
      return;
    }
    const registration = await navigator.serviceWorker.register(SW_PATH, { scope: '/' });
    await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    // A subscription made with another key cannot be used with ours.
    if (old && old.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(old.options.applicationServerKey))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
      await old.unsubscribe();
    }
    const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    await saveBrowserPush(subscription.toJSON());
    void tellGateway(true);
    setState('on');
  }, [publicKey]);

  const turnOff = useCallback(async () => {
    const subscription = await currentSubscription();
    if (subscription) {
      await removeBrowserPush(subscription.endpoint);
      await subscription.unsubscribe();
    }
    void tellGateway(false);
    setState('off');
  }, []);

  return { state, turnOn, turnOff };
}

/** Chrome on Android (and desktop) offers its own install prompt; this keeps it for a button of ours. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function useInstallPrompt(): { canInstall: boolean; install: () => Promise<void> } {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);
  useEffect(() => {
    const keep = (prompt: Event) => {
      prompt.preventDefault();
      setEvent(prompt as InstallPromptEvent);
    };
    const installed = () => setEvent(null);
    window.addEventListener('beforeinstallprompt', keep);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', keep);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);
  const install = useCallback(async () => {
    if (!event) return;
    await event.prompt();
    await event.userChoice;
    setEvent(null);
  }, [event]);
  return { canInstall: event !== null, install };
}

/**
 * Before signing out: this browser stops getting the account's notifications, so the next person on a shared phone
 * never sees them. Runs while the session still exists (the server needs it to remove the browser); gives up after
 * a few seconds so signing out never hangs.
 */
export async function forgetThisBrowser(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const work = (async () => {
    const subscription = await currentSubscription();
    if (!subscription) return;
    await removeBrowserPush(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe().catch(() => false);
  })();
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 4000))]);
}
