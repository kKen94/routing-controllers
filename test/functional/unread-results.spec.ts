import { Readable } from 'node:stream';
import { Get, InternalServerError, JsonController, UseInterceptor } from '../../src';
import { drivers } from '../utilities/drivers';
import { ForeignReadable } from '../utilities/foreign-readable';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

// A result that no response takes, since an interceptor failed after the action returned it, is ended: a stream would
// otherwise keep its file open, and an iterable the cursor of its database.

/** What an action returned, and whether something ended it. */
let given: unknown;
const ended: string[] = [];
const lateErrors: unknown[] = [];

function fail(): never {
  throw new InternalServerError('from the interceptor');
}

@JsonController()
class GivenController {
  @Get('/last')
  @UseInterceptor(fail, { priority: -1 })
  last(): unknown {
    return given;
  }

  @Get('/first')
  @UseInterceptor(fail, { priority: 1 })
  first(): unknown {
    return given;
  }
}

/** An iterable that tells when it is closed. */
function iterable(close: () => void): AsyncIterable<unknown> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () => new Promise(() => undefined),
      return: () => {
        close();
        return Promise.resolve({ done: true, value: undefined });
      },
    }),
  };
}

function nodeStream(): Readable {
  return new Readable({
    read: () => undefined,
    destroy: (error, callback) => {
      ended.push('stream');
      callback(error);
    },
  });
}

describe.each(drivers)('a result that no response takes on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [GivenController], onLateError: error => lateErrors.push(error) }));

  beforeEach(() => {
    ended.length = 0;
    lateErrors.length = 0;
  });

  it.each<[kind: string, make: () => unknown, ended: string[]]>([
    ['a stream', nodeStream, ['stream']],
    ['a web stream', () => new ReadableStream({ cancel: () => void ended.push('web') }), ['web']],
    ['an async iterable', () => iterable(() => ended.push('iterable')), ['iterable']],
    ['an iterable without a return()', () => ({ [Symbol.asyncIterator]: () => ({ next: () => later({}) }) }), []],
    ['any other value', () => ({ id: 1 }), []],
  ])('is ended, for %s', async (_kind, make, calls) => {
    for (const path of ['/first', '/last']) {
      ended.length = 0;
      given = make();
      expect((await fetch(`${server.url}${path}`)).status).toBe(500);
      await later(undefined);
      expect(ended).toEqual(calls);
    }
    expect(lateErrors).toEqual([]);
  });

  it('is ended when it is a stream of another library', async () => {
    const stream = new ForeignReadable(['a']);
    given = stream;
    await fetch(`${server.url}/last`);
    expect(stream.destroyed).toBe(true);
  });

  it('gives the failure of its clean-up to onLateError, and the client the error of the interceptor', async () => {
    const failure = new Error('The cursor is lost.');
    const failing = new Readable({ read: () => undefined, destroy: (_error, callback) => callback(failure) });
    const throwing = iterable(() => {
      throw failure;
    });
    for (given of [failing, throwing]) {
      lateErrors.length = 0;
      const response = await fetch(`${server.url}/last`);
      expect(await response.json()).toMatchObject({ status: 500, detail: 'from the interceptor' });
      await later(undefined);
      expect(lateErrors).toEqual([failure]);
    }
  });
});
