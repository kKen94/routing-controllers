import { EventEmitter } from 'node:events';

/**
 * A readable stream of another library, such as those that readable-stream makes: it has the methods and fields of a
 * Node.js Readable, but it is no instance of Node's Stream. As a Readable does, it starts to flow when something
 * listens to its data, and emits `end`, then `close`.
 */
export class ForeignReadable extends EventEmitter {
  readable = true;
  readonly readableObjectMode = false;
  destroyed = false;
  private flowing = false;
  private readonly chunks: string[];

  constructor(chunks: readonly string[]) {
    super();
    this.chunks = [...chunks];
    this.on('newListener', (event: string | symbol) => {
      if (event === 'data') this.resume();
    });
  }

  /** How many chunks nobody read yet. */
  get left(): number {
    return this.chunks.length;
  }

  read(): Buffer | null {
    const chunk = this.chunks.shift();
    return chunk === undefined ? null : Buffer.from(chunk);
  }

  pause(): this {
    this.flowing = false;
    return this;
  }

  resume(): this {
    if (!this.flowing) {
      this.flowing = true;
      setImmediate(() => {
        this.flow();
      });
    }
    return this;
  }

  pipe<T extends NodeJS.WritableStream>(destination: T, options?: { end?: boolean }): T {
    this.on('data', (chunk: Buffer) => {
      if (!destination.write(chunk)) {
        this.pause();
        destination.once('drain', () => this.resume());
      }
    });
    if (options?.end !== false) this.once('end', () => destination.end());
    return destination;
  }

  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.readable = false;
      this.flowing = false;
      setImmediate(() => this.emit('close'));
    }
    return this;
  }

  private flow(): void {
    while (this.flowing && !this.destroyed) {
      const chunk = this.read();
      if (chunk === null) {
        this.readable = false;
        this.emit('end');
        this.destroy();
        return;
      }
      this.emit('data', chunk);
    }
  }
}

/**
 * An object with a `pipe()` method that is no stream, as an RxJS Observable.
 */
export class PipeableValue {
  readonly items: number[];

  constructor(items: number[]) {
    this.items = items;
  }

  pipe(): this {
    return this;
  }

  subscribe(): void {
    // An Observable delivers its items here.
  }
}
