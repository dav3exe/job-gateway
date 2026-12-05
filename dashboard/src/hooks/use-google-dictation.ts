'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_DICTATION_SECONDS, type Dictation, type DictationStatus } from '@/hooks/dictation-types';

/**
 * The parts of the Web Speech API's SpeechRecognition used here. TypeScript's DOM types have its
 * result lists but not the recognizer itself.
 */
interface RecognitionResultEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultList;
}
interface RecognitionErrorEvent extends Event {
  readonly error: string;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

/** Chrome and Edge have it (Chrome as webkitSpeechRecognition); Firefox does not. */
export function speechRecognition(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** Errors that end the recording; anything else (a long silence) just restarts listening. */
const FATAL_ERRORS: Record<string, string> = {
  'not-allowed': 'The browser blocked the microphone. Allow it for this site and try again.',
  'service-not-allowed': 'Speech recognition is turned off in this browser.',
  'audio-capture': 'No microphone found, or another app is using it.',
  network: "Could not reach Google's speech service. Check the internet connection and try again.",
  'language-not-supported': "Google's speech service does not support this browser's language.",
};

/** If the browser never reports the end after Stop, finish anyway with what was heard. */
const FINISH_TIMEOUT_MS = 5000;

interface Session {
  recognition: Recognition;
  timer: ReturnType<typeof setInterval>;
  /** Text from earlier listening runs (the browser ends a run after a long silence; it is restarted). */
  committed: string;
  /** Final text of the current run. */
  runText: string;
  stopping: boolean;
  discarded: boolean;
  finished: boolean;
  fatal: string | null;
}

const join = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');

/**
 * Speak instead of typing, for up to ten minutes, with the browser's own speech recognition: in
 * Chrome that is Google's speech service, so the audio is sent to Google. No language is set, so
 * the browser's default is used. Words show as `liveText` while you speak; when you stop, the whole
 * text goes to `onText`.
 */
export function useGoogleDictation(onText: (text: string) => void): Dictation {
  const [status, setStatus] = useState<DictationStatus>('idle');
  const [seconds, setSeconds] = useState(0);
  const [liveText, setLiveText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  const onTextRef = useRef(onText);

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  /** Ends a session once: hands over the text unless it was thrown away. */
  const finish = useCallback((current: Session) => {
    if (current.finished) return;
    current.finished = true;
    clearInterval(current.timer);
    if (session.current === current) session.current = null;
    if (current.discarded) return;
    const text = join(current.committed, current.runText);
    if (current.fatal) setError(current.fatal);
    if (text) onTextRef.current(text);
    else if (!current.fatal) setError('No speech was heard. Try again a little closer to the microphone.');
    setLiveText('');
    setStatus('idle');
  }, []);

  const stop = useCallback(() => {
    const current = session.current;
    if (!current || current.stopping) return;
    current.stopping = true;
    setStatus('finishing');
    // stop() lets the browser send its last words, then fires onend, which finishes.
    current.recognition.stop();
    setTimeout(() => {
      finish(current);
    }, FINISH_TIMEOUT_MS);
  }, [finish]);

  /** Stops and throws everything away (Escape, closing the box, leaving the page). */
  const cancel = useCallback(() => {
    const current = session.current;
    if (!current) return;
    current.discarded = true;
    current.stopping = true;
    current.recognition.abort();
    finish(current);
    setLiveText('');
    setStatus('idle');
  }, [finish]);

  const start = useCallback(() => {
    if (session.current) return Promise.resolve();
    setError(null);
    setLiveText('');
    const Recognizer = speechRecognition();
    if (!Recognizer) {
      setError('This browser has no speech recognition. Use Chrome.');
      return Promise.resolve();
    }

    const recognition = new Recognizer();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    const current: Session = {
      recognition,
      timer: setInterval(() => {
        setSeconds((value) => value + 1);
      }, 1000),
      committed: '',
      runText: '',
      stopping: false,
      discarded: false,
      finished: false,
      fatal: null,
    };

    recognition.onresult = (event) => {
      if (current.discarded) return;
      // The list holds every result of this run; rebuild it so corrected words replace the old guess.
      let finalText = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const words = result?.[0]?.transcript ?? '';
        if (result?.isFinal) finalText = join(finalText, words);
        else interim = join(interim, words);
      }
      current.runText = finalText;
      setLiveText(join(current.committed, finalText, interim));
    };

    recognition.onerror = (event) => {
      const fatal = FATAL_ERRORS[event.error];
      if (fatal && !current.discarded) {
        current.fatal = fatal;
        current.stopping = true;
      }
    };

    recognition.onend = () => {
      current.committed = join(current.committed, current.runText);
      current.runText = '';
      if (current.stopping || current.discarded) {
        finish(current);
        return;
      }
      // The browser ended the run on its own (a long silence): keep listening.
      try {
        recognition.start();
      } catch {
        finish(current);
      }
    };

    session.current = current;
    setSeconds(0);
    setStatus('recording');
    try {
      recognition.start();
    } catch {
      current.discarded = true;
      finish(current);
      setStatus('idle');
      setError('Could not start speech recognition. Try again.');
    }
    return Promise.resolve();
  }, [finish]);

  // Stop at ten minutes; what was said is still kept.
  useEffect(() => {
    if (status === 'recording' && seconds >= MAX_DICTATION_SECONDS) stop();
  }, [status, seconds, stop]);

  // Never leave the microphone on after the box is gone.
  useEffect(() => cancel, [cancel]);

  return { status, seconds, liveText, error, maxSeconds: MAX_DICTATION_SECONDS, start, stop, cancel };
}
