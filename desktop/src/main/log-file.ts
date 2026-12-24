import { createWriteStream, renameSync, statSync, type WriteStream } from 'node:fs';

/**
 * An append-only log that never blocks the main process: one stream kept open, its size counted in memory.
 * Past maxBytes it is set aside as `<path>.1` (replacing an older one) and a new file starts. Text written
 * while the old file closes waits in order, so nothing is lost or reordered. A file error is only printed.
 */
export class LogFile {
  private stream: WriteStream | null = null;
  private size = 0;
  /** Text waiting while a full log closes; null when no rotation runs. */
  private queued: string[] | null = null;
  private rotation: Promise<void> | null = null;

  constructor(
    private readonly path: string,
    private readonly maxBytes: number,
  ) {}

  write(text: string): void {
    if (this.queued) {
      this.queued.push(text);
      return;
    }
    const stream = this.stream ?? this.open();
    const bytes = Buffer.byteLength(text);
    if (this.size > 0 && this.size + bytes > this.maxBytes) {
      this.rotate(stream, text);
      return;
    }
    stream.write(text);
    this.size += bytes;
  }

  /** Writes out everything waiting and closes the file; a later write opens it again. */
  async close(): Promise<void> {
    await this.rotation;
    const stream = this.stream;
    this.stream = null;
    if (!stream || stream.destroyed) return;
    await new Promise<void>((resolve) => {
      stream.once('close', resolve);
      stream.end();
    });
  }

  private open(): WriteStream {
    try {
      this.size = statSync(this.path, { throwIfNoEntry: false })?.size ?? 0;
    } catch {
      this.size = 0;
    }
    const stream = createWriteStream(this.path, { flags: 'a' });
    stream.on('error', (error) => {
      console.error(`Could not write ${this.path}: ${error.message}`);
      if (this.stream === stream) this.stream = null;
    });
    this.stream = stream;
    return stream;
  }

  private rotate(old: WriteStream, first: string): void {
    this.queued = [first];
    this.stream = null;
    this.rotation = new Promise<void>((resolve) => {
      const reopen = () => {
        let renamed = true;
        try {
          renameSync(this.path, `${this.path}.1`);
        } catch (error) {
          renamed = false;
          console.error(`Could not set aside ${this.path}: ${error instanceof Error ? error.message : String(error)}`);
        }
        const queued = this.queued ?? [];
        this.queued = null;
        this.rotation = null;
        const next = this.open();
        // A log that cannot be set aside keeps growing, and is tried again after another maxBytes.
        if (!renamed) this.size = 0;
        for (const text of queued) {
          next.write(text);
          this.size += Buffer.byteLength(text);
        }
        resolve();
      };
      // 'close' comes once every earlier write has reached the file (also after an error).
      if (old.closed) reopen();
      else {
        old.once('close', reopen);
        old.end();
      }
    });
  }
}
