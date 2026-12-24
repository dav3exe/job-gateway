'use client';

import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanTranscript, SpeechSegmenter, toPcm16 } from '@/lib/speech-segments';
import { MAX_DICTATION_SECONDS, type Dictation, type DictationStatus } from '@/hooks/dictation-types';

const MAX_SECONDS = MAX_DICTATION_SECONDS;

/** Copies each block of microphone samples to the page. Loaded from a blob URL, so no extra file is served. */
const TAP_WORKLET = `
registerProcessor('mic-tap', class extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
});
`;

interface Session {
  stream: MediaStream;
  context: AudioContext;
  timer: ReturnType<typeof setInterval>;
  segmenter: SpeechSegmenter;
  /** Pieces are transcribed one after another, so their text stays in the order you said it. */
  queue: Promise<void>;
  text: string;
  failed: boolean;
  /** Set by cancel(): anything still being transcribed is thrown away. */
  discarded: boolean;
}

function micError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser blocked the microphone. Allow it for this site and try again.';
  if (name === 'NotFoundError') return 'No microphone found.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app.';
  return 'Could not start the microphone.';
}

async function transcribePiece(audio16k: Float32Array): Promise<string> {
  try {
    return cleanTranscript(await browserGateway.transcribe(toPcm16(audio16k)));
  } catch (error) {
    throw new Error(error instanceof GatewayError ? error.message : 'Could not turn that into text.');
  }
}

/**
 * Fallback dictation for browsers without speech recognition (Firefox); Chrome uses Google's instead
 * (see use-google-dictation.ts). Each time you pause, what you just said is turned
 * into text by the gateway's local Whisper model (English only) and shown as `liveText`; the audio
 * never leaves this computer. When you stop, the whole text goes to `onText`.
 */
export function useLocalDictation(onText: (text: string) => void): Dictation {
  const [status, setStatus] = useState<DictationStatus>('idle');
  const [seconds, setSeconds] = useState(0);
  const [liveText, setLiveText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  /** The start() still waiting for the microphone; stop() and cancel() clear it, so a late stream is turned off. */
  const starting = useRef<object | null>(null);
  const onTextRef = useRef(onText);

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  /** Turns the microphone off. The browser's recording indicator goes away. */
  const release = useCallback((current: Session) => {
    clearInterval(current.timer);
    for (const track of current.stream.getTracks()) track.stop();
    void current.context.close();
  }, []);

  const stop = useCallback(() => {
    starting.current = null;
    const current = session.current;
    if (!current || current.discarded) return;
    session.current = null;
    current.segmenter.flush();
    release(current);
    setStatus('finishing');
    void current.queue.then(() => {
      if (current.discarded) return;
      if (current.text) onTextRef.current(current.text);
      else if (!current.failed) setError('No speech was heard. Try again a little closer to the microphone.');
      setLiveText('');
      setStatus('idle');
    });
  }, [release]);

  /** Stops and throws everything away (Escape, closing the box, leaving the page). */
  const cancel = useCallback(() => {
    starting.current = null;
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.discarded = true;
    release(current);
    setLiveText('');
    setStatus('idle');
  }, [release]);

  const start = useCallback(async () => {
    if (session.current || starting.current) return;
    const attempt = {};
    starting.current = attempt;
    const wanted = () => starting.current === attempt;
    setError(null);
    setLiveText('');
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      starting.current = null;
      setError('This browser cannot record audio here. Try Chrome or Edge.');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (cause) {
      if (wanted()) {
        starting.current = null;
        setError(micError(cause));
      }
      return;
    }
    if (!wanted()) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    const context = new AudioContext();
    const workletUrl = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'text/javascript' }));
    try {
      await context.audioWorklet.addModule(workletUrl);
    } catch {
      for (const track of stream.getTracks()) track.stop();
      void context.close();
      if (wanted()) {
        starting.current = null;
        setError('Could not start recording in this browser.');
      }
      return;
    } finally {
      URL.revokeObjectURL(workletUrl);
    }
    if (!wanted()) {
      for (const track of stream.getTracks()) track.stop();
      void context.close();
      return;
    }
    starting.current = null;

    const current: Session = {
      stream,
      context,
      timer: setInterval(() => {
        setSeconds((value) => value + 1);
      }, 1000),
      queue: Promise.resolve(),
      text: '',
      failed: false,
      discarded: false,
      segmenter: new SpeechSegmenter(context.sampleRate, (piece) => {
        current.queue = current.queue.then(async () => {
          if (current.discarded) return;
          try {
            const words = await transcribePiece(piece);
            if (current.discarded || !words) return;
            current.text = current.text ? `${current.text} ${words}` : words;
            setLiveText(current.text);
          } catch (cause) {
            if (current.discarded) return;
            current.failed = true;
            setError(`${cause instanceof Error ? cause.message : 'Could not turn that into text.'} Some words may be missing.`);
          }
        });
      }),
    };

    const source = context.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(context, 'mic-tap');
    tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!current.discarded) current.segmenter.push(event.data);
    };
    // A silent path to the speakers keeps the browser processing the tap.
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(tap).connect(mute).connect(context.destination);

    session.current = current;
    setSeconds(0);
    setStatus('recording');
  }, []);

  // Stop at ten minutes; what was said is still kept.
  useEffect(() => {
    if (status === 'recording' && seconds >= MAX_SECONDS) stop();
  }, [status, seconds, stop]);

  // Never leave the microphone on after the box is gone.
  useEffect(() => cancel, [cancel]);

  return { status, seconds, liveText, error, maxSeconds: MAX_SECONDS, start, stop, cancel };
}
