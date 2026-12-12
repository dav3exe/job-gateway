/**
 * The parts of sherpa-onnx-node (2.0.4) the gateway uses. The package ships JavaScript with JSDoc only;
 * these match its types.js and non-streaming-asr.js. It is CommonJS, so an ESM import() sees it as `default`.
 */
declare module 'sherpa-onnx-node' {
  export interface Waveform {
    samples: Float32Array;
    sampleRate: number;
  }

  export class OfflineStream {
    acceptWaveform(wave: Waveform): void;
  }

  export interface OfflineRecognizerConfig {
    modelConfig: {
      transducer: { encoder: string; decoder: string; joiner: string };
      tokens: string;
      numThreads?: number;
      modelType?: string;
      debug?: boolean | number;
    };
  }

  export class OfflineRecognizer {
    static createAsync(config: OfflineRecognizerConfig): Promise<OfflineRecognizer>;
    createStream(): OfflineStream;
    decodeAsync(stream: OfflineStream): Promise<{ text: string }>;
  }

  export interface SpokenLanguageIdentificationConfig {
    whisper: { encoder: string; decoder: string };
    numThreads?: number;
    debug?: boolean | number;
  }

  export class SpokenLanguageIdentification {
    constructor(config: SpokenLanguageIdentificationConfig);
    createStream(): OfflineStream;
    /** A 2-letter language code such as 'en' or 'fr'. Synchronous. */
    compute(stream: OfflineStream): string;
  }

  const sherpa: {
    OfflineRecognizer: typeof OfflineRecognizer;
    SpokenLanguageIdentification: typeof SpokenLanguageIdentification;
  };
  export default sherpa;
}
