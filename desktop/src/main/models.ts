import { join } from 'node:path';
import { utilityProcess } from 'electron';
import type { ModelsState } from '../shared/types.js';

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/**
 * Checks for and downloads the gateway's local models (speech to text and search by meaning) with the
 * gateway's own code (app/dist/model-worker.js), in a separate process, into the data folder.
 */
export class Models {
  state: ModelsState = { present: null, downloading: null, error: null };

  constructor(
    private readonly appDir: string,
    private readonly dataDir: string,
    private readonly onChange: () => void,
  ) {}

  check(): Promise<void> {
    return this.run('check');
  }

  /** Resolves true when every model this computer can use is present afterwards. */
  async download(): Promise<boolean> {
    if (this.state.downloading) return false;
    this.state = { ...this.state, downloading: { step: 'Starting', doneBytes: 0, totalBytes: 0 }, error: null };
    this.onChange();
    await this.run('download');
    const { present } = this.state;
    const complete = present?.speech === true && (present.search || !present.searchSupported);
    this.state = {
      ...this.state,
      downloading: null,
      error: complete ? null : (this.state.error ?? 'The download did not finish. Try again; finished files are kept.'),
    };
    this.onChange();
    return complete;
  }

  private run(mode: 'check' | 'download'): Promise<void> {
    return new Promise((resolve) => {
      const child = utilityProcess.fork(join(this.appDir, 'dist', 'model-worker.js'), [mode], {
        cwd: this.dataDir,
        serviceName: 'Job Gateway models',
        stdio: 'ignore',
      });
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      child.on('message', (message: unknown) => {
        const type = field(message, 'type');
        if (type === 'models' || type === 'models-failed') {
          // The last message: the worker has nothing more to do, whether or not its threads let it exit.
          setTimeout(() => {
            child.kill();
          }, 1_000);
        }
        if (type === 'models') {
          this.state = {
            ...this.state,
            present: {
              search: field(message, 'search') === true,
              speech: field(message, 'speech') === true,
              // A gateway from before this field (an older prepared app folder) can run it everywhere it could before.
              searchSupported: field(message, 'searchSupported') !== false,
            },
          };
        } else if (type === 'models-progress') {
          const doneBytes = field(message, 'doneBytes');
          const totalBytes = field(message, 'totalBytes');
          const step = field(message, 'step');
          this.state = {
            ...this.state,
            downloading: {
              step: typeof step === 'string' ? step : '',
              doneBytes: typeof doneBytes === 'number' ? doneBytes : 0,
              totalBytes: typeof totalBytes === 'number' ? totalBytes : 0,
            },
          };
        } else if (type === 'models-failed') {
          const text = field(message, 'message');
          this.state = { ...this.state, error: `The download stopped: ${typeof text === 'string' ? text : 'unknown error'}. Try again; finished files are kept.` };
        }
        this.onChange();
        if (type === 'models' || type === 'models-failed') finish();
      });
      child.once('exit', finish);
    });
  }
}
