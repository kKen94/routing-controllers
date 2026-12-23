import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { isStream } from '../utils/is-stream.util.js';
import { kindOf } from '../utils/kind-of.util.js';
import { bareMediaType, EVENT_STREAM, isJsonMediaType } from '../utils/media-type.util.js';
import { serverSentEvent } from './server-sent-event.js';

/**
 * What goes out at a time: bytes, or a string, which is sent in UTF-8.
 */
type Chunk = string | NodeJS.ArrayBufferView;

/**
 * How the values of an async iterable are written, one after the other.
 */
interface ValueFormat {
  /**
   * The headers that the response gets, unless something else set them.
   */
  readonly headers: Readonly<Record<string, string>>;

  /**
   * What goes out before the first value.
   */
  readonly start: string;

  /**
   * What goes out between two values.
   */
  readonly separator: string;

  /**
   * What goes out after the last value.
   */
  readonly end: string;

  /**
   * Writes a value. `json` gives the JSON of a value, or of the data of an event, as it goes out, and `action` the name
   * of the action, for the errors.
   */
  readonly write: (value: unknown, json: (value: unknown) => Promise<string>, action: string) => Chunk | Promise<Chunk>;
}

/**
 * What the driver gives with the values.
 */
interface ValueStreamOptions {
  /**
   * The media type of the response, which gives the format of the values.
   */
  readonly mediaType: string;

  /**
   * The name of the action, for the errors about its values.
   */
  readonly action: string;

  /**
   * The response of Node.js, whose close ends the values.
   */
  readonly response: ServerResponse;

  /**
   * Turns a value into what goes out. The position counts the values, from 0.
   */
  readonly prepare: (value: unknown, position: number) => Promise<unknown>;

  /**
   * Gives the JSON of a prepared value, or undefined for one that JSON leaves out.
   */
  readonly stringify: (value: unknown) => string | undefined;

  /**
   * Gives the error of a failure, also of one without a reason, such as `throw undefined`.
   */
  readonly errorOf: (failure: unknown) => unknown;

  /**
   * Takes the failure of the clean-up of the values, which can no longer change the response.
   */
  readonly report: (error: unknown) => void;
}

/**
 * Where the values come from.
 */
interface ValueSource {
  /**
   * Reads the next value.
   */
  next(): Promise<IteratorResult<unknown, unknown>>;

  /**
   * Ends the values before the last one.
   */
  end(): unknown;
}

/**
 * The formats that write the values one after the other, with nothing around them.
 */
const PLAIN = { headers: {}, start: '', separator: '', end: '' };

const JSON_ARRAY: ValueFormat = {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  start: '[',
  separator: ',',
  end: ']',
  write: (value, json) => json(value),
};

const JSON_LINES: ValueFormat = {
  ...PLAIN,
  write: async (value, json) => `${await json(value)}\n`,
};

/**
 * The headers keep what stands between the server and the client, such as a proxy or a compression, from storing the
 * events, and from holding them back.
 */
const EVENTS: ValueFormat = {
  ...PLAIN,
  headers: { 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' },
  write: serverSentEvent,
};

const CHUNKS: ValueFormat = {
  ...PLAIN,
  write: (value, _json, action) => {
    if (isChunk(value)) return value;
    throw new TypeError(
      `${action}: the values of an async iterable must be strings or bytes, not ${kindOf(value)}, unless the action ` +
        'answers JSON, NDJSON or events.',
    );
  },
};

/**
 * Whether a result goes out value by value: an async iterable, such as the generator of an `async *` method, or a
 * stream that may hold any value. That is a web stream, or a Node.js stream in object mode: the others hold bytes, and
 * go out as they are.
 */
export function givesValues(result: unknown): result is AsyncIterable<unknown> {
  if (typeof result !== 'object' || result === null) return false;
  if (typeof (result as Partial<AsyncIterable<unknown>>)[Symbol.asyncIterator] !== 'function') return false;
  return !isStream(result) || (result as { readableObjectMode?: boolean }).readableObjectMode !== false;
}

/**
 * Opens an async iterable as a stream of bytes, in the format of the media type of the response. It waits for the first
 * value, so that an error before it is answered as any error of the action, then sets the headers of the format. The
 * stream asks for a value once the response took the one before. A client that leaves ends the values, whatever they
 * wait for, and gives a stream that is over.
 */
export async function openValues(values: AsyncIterable<unknown>, options: ValueStreamOptions): Promise<Readable> {
  const { response } = options;
  const reader = new ValueReader(values, options);
  const { promise: left, resolve } = Promise.withResolvers<undefined>();
  const leave = (): void => {
    reader.close();
    resolve(undefined);
  };
  if (isClosed(response)) leave();
  response.once('close', leave);
  try {
    // The client that leaves comes first: what the values throw for it, such as the abort of their signal, is dropped.
    const first = await Promise.race([reader.read(), left]);
    for (const [name, value] of Object.entries(reader.headers)) {
      if (!response.hasHeader(name)) response.setHeader(name, value);
    }
    return streamOf(reader, first, options);
  } catch (error) {
    reader.close();
    throw error;
  }
}

/**
 * Ends a result that no response takes, since the action failed after it: a stream, or an async iterable such as the
 * cursor of a database, would stay open. Any other result has nothing to end. `report` takes the failure of its
 * clean-up.
 */
export function endResult(result: unknown, report: (error: unknown) => void): void {
  if (result instanceof ReadableStream) settle(() => result.cancel(), report);
  else if (isStream(result)) settle(() => endStream(result as Readable, report), report);
  else if (givesValues(result)) settle(() => result[Symbol.asyncIterator]().return?.(), report);
}

/**
 * Runs the clean-up of some values without waiting for it, which may take long or never end.
 */
function settle(end: () => unknown, report: (error: unknown) => void): void {
  new Promise(resolve => {
    resolve(end());
  }).catch(report);
}

/**
 * Destroys a stream of Node.js. One of the legacy Stream API may have no destroy().
 */
function endStream(
  stream: Pick<Readable, 'once'> & Partial<Pick<Readable, 'destroy'>>,
  report: (error: unknown) => void,
): unknown {
  stream.once('error', report);
  return stream.destroy?.();
}

/**
 * Whether a response is closed, as when its client left. That of HTTP/2, which Koa can serve, does not say it: its
 * stream does.
 */
function isClosed(response: ServerResponse & { stream?: { destroyed: boolean } }): boolean {
  return (response.stream ?? response).destroyed;
}

/**
 * Reads the values of an async iterable as chunks, in the format of the media type of the response.
 */
class ValueReader {
  private readonly options: ValueStreamOptions;
  private readonly source: ValueSource;
  private readonly isStream: boolean;
  private format: ValueFormat;
  private position = 0;
  private ended = false;

  constructor(values: AsyncIterable<unknown>, options: ValueStreamOptions) {
    this.options = options;
    this.source = sourceOf(values, options.report);
    this.isStream = isStream(values);
    this.format = formatOf(options.mediaType);
  }

  /**
   * The headers of the format, which the first value settles.
   */
  get headers(): Readonly<Record<string, string>> {
    return this.format.headers;
  }

  /**
   * The next chunk, or undefined after the last one and once the reader is closed.
   */
  async read(): Promise<Chunk | undefined> {
    if (this.ended) return undefined;
    const { done, value } = await this.next();
    const chunk = done === true ? this.finish() : await this.write(value);
    this.position += 1;
    return chunk;
  }

  /**
   * Ends the values, once, whatever state they are in. It does not wait for their clean-up, which may take long or
   * never end: neither the answer to an error nor the end of the response depends on it.
   */
  close(): void {
    if (this.ended) return;
    this.ended = true;
    settle(() => this.source.end(), this.options.report);
  }

  /**
   * The next result of the source, which is over once it is done or fails.
   */
  private async next(): Promise<IteratorResult<unknown, unknown>> {
    try {
      const result = await this.source.next();
      if (result.done === true) this.ended = true;
      return result;
    } catch (error) {
      this.ended = true;
      throw error;
    }
  }

  /**
   * Writes a value, after what separates it from the one before.
   */
  private async write(value: unknown): Promise<Chunk> {
    const { options, position } = this;
    // The first value tells a stream that is already written, such as one of CSV lines or the body of a fetch: it goes
    // out as it is. Events keep their headers.
    if (position === 0 && this.isStream && isChunk(value)) {
      this.format = this.format === EVENTS ? { ...EVENTS, write: CHUNKS.write } : CHUNKS;
    }
    const chunk = await this.format.write(
      value,
      // As JSON.stringify writes the items of a list: a value that JSON leaves out, such as undefined, is null.
      async item => options.stringify(await options.prepare(item, position)) ?? 'null',
      options.action,
    );
    // Only JSON has a start and a separator, and its chunks are strings.
    return typeof chunk === 'string' ? (position === 0 ? this.format.start : this.format.separator) + chunk : chunk;
  }

  /**
   * What goes out after the last value: the whole of an empty list, when there was none.
   */
  private finish(): string {
    return this.position === 0 ? this.format.start + this.format.end : this.format.end;
  }
}

/**
 * The format that a media type gives.
 */
function formatOf(contentType: string): ValueFormat {
  const mediaType = bareMediaType(contentType);
  if (mediaType === EVENT_STREAM) return EVENTS;
  if (['application/x-ndjson', 'application/ndjson', 'application/jsonl'].includes(mediaType)) return JSON_LINES;
  return isJsonMediaType(mediaType) ? JSON_ARRAY : CHUNKS;
}

function isChunk(value: unknown): value is Chunk {
  return typeof value === 'string' || ArrayBuffer.isView(value);
}

/**
 * Where the values of an async iterable come from. A stream is ended itself: its iterator would wait for the value that
 * it is reading, which may never come, and does nothing when it read none.
 */
function sourceOf(values: AsyncIterable<unknown>, report: (error: unknown) => void): ValueSource {
  if (values instanceof ReadableStream) {
    const reader = values.getReader();
    return { next: () => reader.read(), end: () => reader.cancel() };
  }
  const iterator = values[Symbol.asyncIterator]();
  if (isStream(values)) return { next: () => iterator.next(), end: () => endStream(values as Readable, report) };
  return { next: () => iterator.next(), end: () => iterator.return?.() };
}

/**
 * The chunks of a reader, whose first one was read, as a stream of bytes, which holds one chunk ahead of the response.
 * Its iterator is not an async generator, which would wait for the value that it is reading before it ends the values
 * of a client that left.
 */
function streamOf(reader: ValueReader, first: Chunk | undefined, { errorOf }: ValueStreamOptions): Readable {
  let opening = first;
  const chunks: AsyncIterableIterator<Chunk, undefined> = {
    [Symbol.asyncIterator]: () => chunks,
    next: async () => {
      try {
        const value = opening ?? (await reader.read());
        opening = undefined;
        return value === undefined ? { done: true, value } : { done: false, value };
      } catch (error) {
        throw errorOf(error) as Error;
      }
    },
    return: () => {
      reader.close();
      return Promise.resolve({ done: true, value: undefined });
    },
  };
  return Readable.from(chunks, { objectMode: false });
}
