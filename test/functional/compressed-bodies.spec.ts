import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { Body } from '../../src/decorators/body.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { PROBLEM_JSON, problem } from '../utilities/problems';

// A compressed body that cannot be decompressed is a fault of the client: both drivers answer it with a 400, in the
// format of the action, as body-parser does on Express. zlib and brotli raise such failures without a status, which
// Koa's parser passed on as a 500.

interface NameBody {
  name?: string;
}

const json = Buffer.from('{"name":"Ada"}');

const corruptBodies: [string, string, Buffer][] = [
  ['a corrupt gzip body', 'gzip', Buffer.from('not gzip at all')],
  ['a corrupt deflate body', 'deflate', Buffer.from('not deflate at all')],
  ['a corrupt brotli body', 'br', Buffer.from('not brotli at all, not at all')],
  ['a gzip body with trailing bytes', 'gzip', Buffer.concat([gzipSync(json), Buffer.from('trailing bytes')])],
  ['a truncated gzip body', 'gzip', gzipSync(json).subarray(0, 20)],
  ['a truncated deflate body', 'deflate', deflateSync(json).subarray(0, 8)],
  ['a truncated brotli body', 'br', brotliCompressSync(json).subarray(0, 5)],
];

@JsonController('/compressed')
class CompressedJsonController {
  @Post('/')
  post(@Body() body: NameBody): unknown {
    return { name: body.name };
  }
}

@Controller('/compressed-text')
class CompressedTextController {
  @Post('/')
  post(@Body() body: string): string {
    return body;
  }
}

describe.each(drivers)('compressed request bodies on %s', (driver, create) => {
  const server = serve(() => create({ controllers: [CompressedJsonController, CompressedTextController] }));

  function post(path: string, encoding: string, body: Buffer, type: string): Promise<Response> {
    return fetch(`${server.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': type, 'content-encoding': encoding },
      body: new Uint8Array(body),
    });
  }

  it.each([
    ['gzip', gzipSync(json)],
    ['deflate', deflateSync(json)],
    ['br', brotliCompressSync(json)],
  ])('takes a %s body', async (encoding, body) => {
    const response = await post('/compressed', encoding, body, 'application/json');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Ada' });
  });

  it.each(corruptBodies)('answers %s with a 400 in the format of the action', async (_case, encoding, body) => {
    const response = await post('/compressed', encoding, body, 'application/json');
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toEqual(problem(400, 'BadRequestError', 'The request body cannot be parsed.'));
  });

  // The other actions parse text on Express, and JSON and forms on Koa.
  it.each(corruptBodies)(
    'answers %s to an action that is not JSON with a 400 in text',
    async (_case, encoding, body) => {
      const type = driver === 'express' ? 'text/plain' : 'application/x-www-form-urlencoded';
      const response = await post('/compressed-text', encoding, body, type);
      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe('The request body cannot be parsed.');
    },
  );
});
