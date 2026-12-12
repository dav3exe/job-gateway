import type { SpeechEngine } from '../services/transcription.service.js';
import { SPEECH_MODELS, speechModelFile } from './models.js';

const THREADS = 4;

/**
 * Loads Parakeet and the language check with sherpa-onnx. The native module is imported here, on first use,
 * so a gateway with transcription off (or a machine where the module cannot load) still starts.
 * Parakeet loads and decodes off the main thread; the language check is synchronous but takes about 0.2 to
 * 0.5 s on a 30 s clip.
 */
export async function loadSherpaSpeech(projectRoot: string): Promise<SpeechEngine> {
  const { default: sherpa } = await import('sherpa-onnx-node');
  const parakeet = (name: string) => speechModelFile(projectRoot, SPEECH_MODELS.parakeet, name);
  const language = (name: string) => speechModelFile(projectRoot, SPEECH_MODELS.language, name);
  const recognizer = await sherpa.OfflineRecognizer.createAsync({
    modelConfig: {
      transducer: { encoder: parakeet('encoder.int8.onnx'), decoder: parakeet('decoder.int8.onnx'), joiner: parakeet('joiner.int8.onnx') },
      tokens: parakeet('tokens.txt'),
      numThreads: THREADS,
      modelType: 'nemo_transducer',
      debug: false,
    },
  });
  const identifier = new sherpa.SpokenLanguageIdentification({
    whisper: { encoder: language('tiny-encoder.int8.onnx'), decoder: language('tiny-decoder.int8.onnx') },
    numThreads: THREADS,
    debug: false,
  });
  return {
    async recognize(samples) {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ samples, sampleRate: 16_000 });
      return (await recognizer.decodeAsync(stream)).text;
    },
    language(samples) {
      const stream = identifier.createStream();
      stream.acceptWaveform({ samples, sampleRate: 16_000 });
      return identifier.compute(stream);
    },
  };
}
