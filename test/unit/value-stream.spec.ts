import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { openValues } from '../../src/driver/value-stream';

// The values of an async iterable before the response is over: a driver of one's own may end the stream itself, and an
// error of the first value is answered while the values could still hold a connection of the database.

function responseOfNode(): ServerResponse {
  return new ServerResponse(new IncomingMessage(new Socket()));
}

function open(
  values: AsyncIterable<unknown>,
  mediaType: string,
  response: ServerResponse,
  prepare = (value: unknown): Promise<unknown> => Promise.resolve(value),
): Promise<Readable> {
  return openValues(values, {
    mediaType,
    action: 'ReportController.get',
    response,
    prepare,
    stringify: value => JSON.stringify(value),
    errorOf: failure => failure,
    report: () => undefined,
  });
}

/** Gives numbers without end, and tells when it is over. */
async function* numbers(ended: () => void): AsyncGenerator<number> {
  try {
    for (let number = 1; ; number += 1) yield await Promise.resolve(number);
  } finally {
    ended();
  }
}

describe('the values of an async iterable', () => {
  it('end with a first value that cannot go out, before the response does', async () => {
    const ended = jest.fn();
    const refused = new Error('The value is not valid.');

    await expect(
      open(numbers(ended), 'application/json', responseOfNode(), () => Promise.reject(refused)),
    ).rejects.toBe(refused);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('end with the stream that gives them, before the response does', async () => {
    const ended = jest.fn();
    const stream = await open(numbers(ended), 'application/json', responseOfNode());
    expect(ended).not.toHaveBeenCalled();

    stream.destroy();
    await once(stream, 'close');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['text/csv', {}],
    ['application/x-ndjson', {}],
    ['text/event-stream', { 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' }],
  ])('keep the headers of %s when a stream has them written already', async (mediaType, headers) => {
    const response = responseOfNode();
    const stream = await open(Readable.from(['one\n', 'two\n']), mediaType, response);

    expect(response.getHeaders()).toEqual(headers);
    expect(Buffer.concat(await stream.toArray()).toString()).toBe('one\ntwo\n');
  });
});
