'use client';

import { useEffect, useState } from 'react';

/**
 * Whether this site may reach the gateway on 127.0.0.1, under Chrome's Local Network Access permission.
 * - not-needed: the dashboard itself runs on this computer, so the browser does not ask.
 * - unknown: the browser has no such permission to read (Firefox, Safari, older Chrome): just try.
 * - prompt: the browser will ask the first time the page reaches the gateway.
 * - granted, denied: the owner chose Allow or Block.
 * `checking` until the browser answers.
 */
export type LocalNetworkAccess = 'checking' | 'not-needed' | 'unknown' | 'prompt' | 'granted' | 'denied';

/** Chrome's name for reaching 127.0.0.1, then the single name earlier versions used. */
const PERMISSION_NAMES = ['loopback-network', 'local-network-access'];

function isLoopbackPage(): boolean {
  const host = window.location.hostname;
  return host === 'localhost' || host === '[::1]' || host.startsWith('127.');
}

async function queryPermission(): Promise<PermissionStatus | null> {
  for (const name of PERMISSION_NAMES) {
    try {
      // The names are newer than TypeScript's PermissionName list.
      return await navigator.permissions.query({ name: name as PermissionName });
    } catch {
      // Not a permission this browser knows: try the next name.
    }
  }
  return null;
}

export function useLocalNetworkAccess(): LocalNetworkAccess {
  const [access, setAccess] = useState<LocalNetworkAccess>('checking');

  useEffect(() => {
    let status: PermissionStatus | null = null;
    let gone = false;
    const update = () => {
      if (status) setAccess(status.state);
    };
    // A page on this computer is not asked (and the browser may still report "denied" for it).
    const found = isLoopbackPage() ? Promise.resolve('not-needed' as const) : queryPermission();
    void found.then((result) => {
      if (gone) return;
      if (result === 'not-needed' || result === null) {
        setAccess(result ?? 'unknown');
        return;
      }
      status = result;
      update();
      // Follows the owner's choice in the prompt or in site settings without a reload.
      result.addEventListener('change', update);
    });
    return () => {
      gone = true;
      status?.removeEventListener('change', update);
    };
  }, []);

  return access;
}
