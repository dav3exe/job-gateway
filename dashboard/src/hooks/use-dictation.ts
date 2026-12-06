'use client';

import { useSyncExternalStore } from 'react';
import type { Dictation } from '@/hooks/dictation-types';
import { speechRecognition, useGoogleDictation } from '@/hooks/use-google-dictation';
import { useLocalDictation } from '@/hooks/use-local-dictation';

/** google: the browser's speech recognition (Google's service in Chrome). local: the gateway's Whisper model. */
export type DictationEngine = 'google' | 'local';

const neverChanges = () => () => undefined;

/**
 * Dictation for the instructions box. Uses the browser's speech recognition, which in Chrome is
 * Google's and copes with accents far better than the small local model; browsers without it
 * (Firefox) fall back to the gateway's local Whisper model.
 */
export function useDictation(onText: (text: string) => void): Dictation & { engine: DictationEngine } {
  // false on the server and during hydration, then the real answer in the browser.
  const hasGoogle = useSyncExternalStore(
    neverChanges,
    () => speechRecognition() !== null,
    () => false,
  );
  const google = useGoogleDictation(onText);
  const local = useLocalDictation(onText);
  return hasGoogle ? { ...google, engine: 'google' } : { ...local, engine: 'local' };
}
