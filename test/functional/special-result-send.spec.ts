import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { drivers } from '../utilities/drivers';
import { ForeignReadable, PipeableValue } from '../utilities/foreign-readable';
import { serve } from '../utilities/listen';

describe.each(drivers)('special result value treatment on %s', (_driver, create) => {
  const rawData = [0xff, 0x66, 0xaa, 0xcc];

  @JsonController()
  class HandledController {
    @Get('/stream')
    @ContentType('text/plain')
    getStream(): NodeJS.ReadableStream {
      return createReadStream(join(__dirname, '../resources/sample-text-file.txt'));
    }

    @Get('/buffer')
    @ContentType('application/octet-stream')
    getBuffer(): Buffer {
      return Buffer.from(rawData);
    }

    @Get('/array')
    @ContentType('application/octet-stream')
    getUIntArray(): Uint8Array {
      return new Uint8Array(rawData);
    }

    @Get('/foreign-stream')
    @ContentType('text/plain')
    getForeignStream(): ForeignReadable {
      return new ForeignReadable(['Hello ', 'World!']);
    }

    @Get('/pipeable')
    getPipeable(): PipeableValue {
      return new PipeableValue([1, 2]);
    }

    // Without @ContentType(), binary data and streams are labeled as bytes, so that a browser never guesses their type.
    @Get('/untyped/buffer')
    getUntypedBuffer(): Buffer {
      return Buffer.from('<script>alert(1)</script>');
    }

    @Get('/untyped/array')
    getUntypedArray(): Uint8Array {
      return new TextEncoder().encode('<script>alert(1)</script>');
    }

    @Get('/untyped/stream')
    getUntypedStream(): NodeJS.ReadableStream {
      return Readable.from([Buffer.from('<script>alert(1)</script>')]);
    }

    @Get('/untyped/web-stream')
    getUntypedWebStream(): ReadableStream<Uint8Array> {
      return new Blob(['<script>alert(1)</script>']).stream();
    }
  }

  const server = serve(() => create({ controllers: [HandledController] }));

  it('should pipe stream to response', async () => {
    const response = await fetch(`${server.url}/stream`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe('Hello World!');
  });

  it('pipes a readable stream of another library', async () => {
    const response = await fetch(`${server.url}/foreign-stream`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe('Hello World!');
  });

  it('sends a result with a pipe() method that is no stream, such as an Observable, as JSON', async () => {
    const response = await fetch(`${server.url}/pipeable`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({ items: [1, 2] });
  });

  it('should send raw binary data from Buffer', async () => {
    const response = await fetch(`${server.url}/buffer`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual(rawData);
  });

  it('should send raw binary data from UIntArray', async () => {
    const response = await fetch(`${server.url}/array`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual(rawData);
  });

  it.each(['buffer', 'array', 'stream', 'web-stream'])(
    'labels %s results without @ContentType() as application/octet-stream',
    async kind => {
      const response = await fetch(`${server.url}/untyped/${kind}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/octet-stream');
      expect(await response.text()).toBe('<script>alert(1)</script>');
    },
  );
});
