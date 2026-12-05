/** recording: listening. finishing: stopped, the last words are being written. */
export type DictationStatus = 'idle' | 'recording' | 'finishing';

/** What every dictation engine gives the instructions box. */
export interface Dictation {
  status: DictationStatus;
  seconds: number;
  /** The words heard so far, shown in grey while recording. */
  liveText: string;
  error: string | null;
  maxSeconds: number;
  start: () => Promise<void>;
  stop: () => void;
  cancel: () => void;
}

/** Ten minutes; a forgotten microphone stops itself. */
export const MAX_DICTATION_SECONDS = 600;
