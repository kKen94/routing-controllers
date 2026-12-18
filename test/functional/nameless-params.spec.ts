import { BodyParam } from '../../src/decorators/body-param.decorator';
import { CookieParam } from '../../src/decorators/cookie-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { uploadDrivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

// JavaScript can call the decorators that read a named value without the name that their types require. Such a
// parameter reads no value, rather than the value of the key `undefined` of the request, and an upload parameter
// without a name has no field.
const noName = undefined as unknown as string;

@JsonController('/nameless')
class NamelessController {
  @Get('/header')
  header(@HeaderParam(noName) value?: string): unknown {
    return { value: value ?? null };
  }

  @Get('/query')
  query(@QueryParam(noName) value?: string): unknown {
    return { value: value ?? null };
  }

  @Get('/cookie')
  cookie(@CookieParam(noName) value?: string): unknown {
    return { value: value ?? null };
  }

  @Post('/body')
  body(@BodyParam(noName) value?: string): unknown {
    return { value: value ?? null };
  }

  @Post('/upload')
  upload(@UploadedFile(noName) file: unknown): unknown {
    return { file: file ?? null };
  }
}

describe.each(uploadDrivers)('parameters without a name on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [NamelessController] }));

  async function valueOf(response: Promise<Response>): Promise<unknown> {
    const received = await response;
    expect(received.status).toBe(200);
    return received.json();
  }

  it('reads no header', async () => {
    expect(await valueOf(fetch(`${server.url}/nameless/header`, { headers: { undefined: 'sent' } }))).toEqual({
      value: null,
    });
  });

  it('reads no query parameter', async () => {
    expect(await valueOf(fetch(`${server.url}/nameless/query?undefined=sent`))).toEqual({ value: null });
  });

  it('reads no cookie', async () => {
    expect(await valueOf(fetch(`${server.url}/nameless/cookie`, { headers: { cookie: 'undefined=sent' } }))).toEqual({
      value: null,
    });
  });

  it('reads no body parameter', async () => {
    expect(await valueOf(fetch(`${server.url}/nameless/body`, jsonRequest({ undefined: 'sent' })))).toEqual({
      value: null,
    });
  });

  it('takes no file, and refuses one sent for it as a file in an unexpected field', async () => {
    expect(await valueOf(fetch(`${server.url}/nameless/upload`, { method: 'POST', body: new FormData() }))).toEqual({
      file: null,
    });

    const body = new FormData();
    body.append('undefined', new Blob(['sent']), 'sent.txt');
    const response = await fetch(`${server.url}/nameless/upload`, { method: 'POST', body });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      name: 'BadRequestError',
      detail: 'The upload is not valid: Unexpected file field.',
    });
  });
});
