import { PassThrough, Readable, Writable } from 'node:stream';
import { isStream } from '../../src/utils/is-stream.util';
import { ForeignReadable, PipeableValue } from '../utilities/foreign-readable';

// A stream is what Koa takes for one, so that both drivers send the same results as streams.

describe('isStream', () => {
  it('takes the streams of Node.js and the web ReadableStream', () => {
    expect(isStream(Readable.from(['a']))).toBe(true);
    expect(isStream(new PassThrough())).toBe(true);
    expect(isStream(new Writable())).toBe(true);
    expect(isStream(new ReadableStream())).toBe(true);
  });

  it('takes a readable stream of another library, which has the methods and fields of a Readable', () => {
    expect(isStream(new ForeignReadable(['a']))).toBe(true);
  });

  it('refuses an object that only has a pipe() method, such as an Observable', () => {
    expect(isStream(new PipeableValue([1]))).toBe(false);
    expect(isStream({ pipe: () => undefined })).toBe(false);
  });

  it.each([
    ['readable', false],
    ['pipe', undefined],
    ['readableObjectMode', undefined],
    ['destroyed', undefined],
    ['read', undefined],
    ['destroy', undefined],
  ])('refuses a lookalike whose %s is %s', (field, value) => {
    const lookalike = Object.assign(new ForeignReadable(['a']), { [field]: value });
    expect(isStream(lookalike)).toBe(false);
  });

  it.each([null, undefined, 'text', 1, Buffer.from('a'), {}, []])('refuses %p', value => {
    expect(isStream(value)).toBe(false);
  });
});
