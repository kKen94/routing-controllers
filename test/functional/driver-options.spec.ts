import koaCors from '@koa/cors';
import koaMulter from '@koa/multer';
import cors from 'cors';
import express from 'express';
import Koa from 'koa';
import multer from 'multer';
import { Body } from '../../src/decorators/body.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { createExecutor } from '../../src/driver/create-executor';
import type { AnyClass } from '../../src/index';
import { ExpressDriver } from '../../src/express';
import type { ExpressServerOptions } from '../../src/express';
import { KoaDriver } from '../../src/koa';
import type { KoaServerOptions } from '../../src/koa';
import { serve } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest, sampleFile } from '../utilities/requests';

// The server factories, such as useKoaServer, create their driver with the cors, multer and bodyParser options of the
// server. An application that creates the driver itself, as the guide does to give KoaDriver a router of its own, gives
// them to the driver. createExecutor accepts them only then: it would otherwise drop them without a sign.

const ORIGIN = 'https://example.test';

const expressOptions: ExpressServerOptions = {
  routePrefix: '/api',
  cors: cors({ origin: ORIGIN }),
  multer,
  bodyParser: { json: { limit: '1kb' } },
};

const koaOptions: KoaServerOptions = {
  routePrefix: '/api',
  cors: koaCors({ origin: ORIGIN }),
  multer: koaMulter,
  bodyParser: { jsonLimit: '1kb' },
};

@JsonController('/notes')
class NoteController {
  @Post()
  create(@Body() note: { text: string }): unknown {
    return { length: note.text.length };
  }
}

@JsonController('/attachments')
class AttachmentController {
  @Post()
  create(@UploadedFile('file') file: { buffer: Buffer }): unknown {
    return { size: file.buffer.length };
  }
}

/**
 * An Express application that creates its driver with the given options. createExecutor gets all of them.
 */
function expressApplication(controllers: AnyClass[], driverOptions?: ExpressServerOptions): Listenable {
  const app = express();
  createExecutor(new ExpressDriver(app, driverOptions), { ...expressOptions, controllers });
  return app;
}

/**
 * A Koa application that creates its driver with the given options. createExecutor gets all of them.
 */
function koaApplication(controllers: AnyClass[], driverOptions?: KoaServerOptions): Listenable {
  const app = new Koa();
  createExecutor(new KoaDriver(app, undefined, driverOptions), { ...koaOptions, controllers });
  return app;
}

type DriverOption = 'cors' | 'multer' | 'bodyParser';

/**
 * For each driver, a factory of an application whose driver gets all the options but the omitted one, if any.
 */
const applications: [driver: string, create: (controllers: AnyClass[], omitted?: DriverOption) => Listenable][] = [
  [
    'express',
    (controllers, omitted) =>
      expressApplication(controllers, { ...expressOptions, ...(omitted && { [omitted]: undefined }) }),
  ],
  [
    'koa',
    (controllers, omitted) => koaApplication(controllers, { ...koaOptions, ...(omitted && { [omitted]: undefined }) }),
  ],
];

describe.each(applications)('the cors, multer and bodyParser options with a driver of %s', (_driver, create) => {
  describe('given to the driver', () => {
    const server = serve(() => create([NoteController, AttachmentController]));

    it('answer with the CORS headers', async () => {
      const response = await fetch(`${server.url}/api/notes`, jsonRequest({ text: 'note' }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ length: 4 });
      expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    });

    it('limit the bodies', async () => {
      const response = await fetch(`${server.url}/api/notes`, jsonRequest({ text: 'x'.repeat(2000) }));
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual(problem(413, 'PayloadTooLargeError', 'The request body is too large.'));
    });

    it('give the uploads to the action', async () => {
      const file = sampleFile();
      const body = new FormData();
      body.append('file', file, 'sample.txt');
      const response = await fetch(`${server.url}/api/attachments`, { method: 'POST', body });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ size: file.size });
    });
  });

  it.each<DriverOption>(['cors', 'multer', 'bodyParser'])(
    'stop the server at startup when only createExecutor gets one of them: %s',
    option => {
      expect(() => create([NoteController], option)).toThrow(
        new TypeError(
          `The ${option} option is for the driver, which did not get it: give it to the constructor of the driver, ` +
            `as in new KoaDriver(app, router, { ${option} }) or new ExpressDriver(app, { ${option} }).`,
        ),
      );
    },
  );
});

describe('an upload without multer', () => {
  it('stops the server at startup, naming the factories and the constructor of the driver', () => {
    expect(() => {
      createExecutor(new ExpressDriver(express()), { controllers: [AttachmentController] });
    }).toThrow(
      "uploads need multer, which the server takes as an option: install multer, import multer from 'multer', and " +
        'pass { multer } to createExpressServer, to useExpressServer or to the constructor of ExpressDriver.',
    );
    expect(() => {
      createExecutor(new KoaDriver(new Koa()), { controllers: [AttachmentController] });
    }).toThrow(
      'uploads need @koa/multer, which the server takes as an option: install multer and @koa/multer, ' +
        "import multer from '@koa/multer', and pass { multer } to createKoaServer, to useKoaServer or to the " +
        'constructor of KoaDriver.',
    );
  });
});
