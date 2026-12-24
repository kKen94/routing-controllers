import { bodyParser } from '@koa/bodyparser';
import express from 'express';
import Koa from 'koa';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import type { AnyClass, RoutingControllersOptions } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import type { ExpressServerOptions } from '../../src/express';
import { createKoaServer, useKoaServer } from '../../src/koa';
import type { KoaServerOptions } from '../../src/koa';
import { serve } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';
import { problem } from '../utilities/problems';

// The body parsers of the drivers have limits of their own: Express parses JSON and text up to 100kb, Koa JSON up to
// 1mb and forms up to 56kb. The bodyParser option of the server sets them for every action, and the options of
// @Body() and @BodyParam() for one action, over those of the server. A larger body is answered with a 413.

interface NameBody {
  name?: string;
}

const PAYLOAD_TOO_LARGE = problem(413, 'PayloadTooLargeError', 'The request body is too large.');

/**
 * A JSON body whose name has the given number of characters.
 */
function nameOf(length: number): string {
  return JSON.stringify({ name: 'x'.repeat(length) });
}

function post(url: string, body: string, type = 'application/json'): Promise<Response> {
  return fetch(url, { method: 'POST', body, headers: { 'content-type': type } });
}

type Driver = 'express' | 'koa';

/**
 * The options of a parser of the driver that accept JSON bodies up to the given limit.
 */
function jsonLimit(driver: Driver, limit: string): object {
  return driver === 'express' ? { limit } : { jsonLimit: limit };
}

/**
 * The controllers, whose decorators give the options of the parsers of the driver.
 */
function controllers(driver: Driver): AnyClass[] {
  @JsonController('/limits')
  class LimitController {
    @Post('/server')
    server(@Body() body: NameBody): unknown {
      return { length: body.name?.length ?? 0 };
    }

    @Post('/action')
    action(@Body({ options: jsonLimit(driver, '10kb') }) body: NameBody): unknown {
      return { length: body.name?.length ?? 0 };
    }

    @Post('/param')
    param(@BodyParam('name', { options: jsonLimit(driver, '100b') }) name: string): unknown {
      return { length: name.length };
    }
  }

  @Controller('/text-limits')
  class TextLimitController {
    // Express gives the text, Koa the form.
    @Post('/')
    text(@Body({ type: driver === 'express' ? String : Object }) body: unknown): string {
      return body === undefined ? 'empty' : 'read';
    }
  }

  return [LimitController, TextLimitController];
}

/**
 * A server factory of one driver that takes the options of the body parsers of its driver.
 */
type BodyParserFactory = (options: RoutingControllersOptions & { bodyParser?: unknown }) => Listenable;

const factories: [Driver, BodyParserFactory][] = [
  ['express', options => createExpressServer(options as ExpressServerOptions)],
  ['koa', options => createKoaServer(options as KoaServerOptions)],
];

describe.each(factories)('the limits of the request bodies on %s', (driver, create) => {
  describe('by default', () => {
    const server = serve(() => create({ controllers: controllers(driver) }));

    // Express takes JSON bodies up to 100kb, Koa up to 1mb.
    it('answer a body over the limit of the driver with a 413', async () => {
      const response = await post(`${server.url}/limits/server`, nameOf(150 * 1024));
      const answer = { status: response.status, body: await response.json() };
      expect(answer).toEqual(
        driver === 'express' ? { status: 413, body: PAYLOAD_TOO_LARGE } : { status: 200, body: { length: 150 * 1024 } },
      );
      const larger = await post(`${server.url}/limits/server`, nameOf(1024 * 1024));
      expect({ status: larger.status, body: await larger.json() }).toEqual({
        status: 413,
        body: PAYLOAD_TOO_LARGE,
      });
    });
  });

  describe('with the bodyParser option', () => {
    const server = serve(() =>
      create({
        controllers: controllers(driver),
        bodyParser:
          driver === 'express'
            ? { json: { limit: '1kb' }, text: { limit: '10b' } }
            : { jsonLimit: '1kb', formLimit: '10b' },
      }),
    );

    it('answer a body over the limit of the server with a 413', async () => {
      const response = await post(`${server.url}/limits/server`, nameOf(2048));
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual(PAYLOAD_TOO_LARGE);
      expect(await (await post(`${server.url}/limits/server`, nameOf(100))).json()).toEqual({ length: 100 });
    });

    it('give the options of @Body() precedence over those of the server', async () => {
      expect(await (await post(`${server.url}/limits/action`, nameOf(2048))).json()).toEqual({ length: 2048 });
      expect((await post(`${server.url}/limits/action`, nameOf(20 * 1024))).status).toBe(413);
    });

    it('give the options of @BodyParam() precedence over those of the server', async () => {
      expect(await (await post(`${server.url}/limits/param`, nameOf(10))).json()).toEqual({ length: 10 });
      expect((await post(`${server.url}/limits/param`, nameOf(200))).status).toBe(413);
    });

    it('apply to the parsers of the actions that are not JSON', async () => {
      // Express parses text there, and Koa forms.
      const type = driver === 'express' ? 'text/plain' : 'application/x-www-form-urlencoded';
      expect(await (await post(`${server.url}/text-limits`, 'a=1', type)).text()).toBe('read');
      const response = await post(`${server.url}/text-limits`, `a=${'x'.repeat(100)}`, type);
      expect(response.status).toBe(413);
      expect(await response.text()).toBe('The request body is too large.');
    });
  });

  // The options of @koa/bodyparser are not checked one by one; those of Express name its two parsers.
  it('stops at startup on a bodyParser option that does not hold the options of the parsers', () => {
    const ofExpress = [{ limit: '1mb' }, { json: '1mb' }, { json: {}, text: '1mb' }, { json: {}, urlencoded: {} }];
    const invalid: unknown[] = ['big', null, [], ...(driver === 'express' ? ofExpress : [])];
    for (const bodyParser of invalid) {
      expect(() => create({ controllers: [], bodyParser })).toThrow(
        new TypeError(
          driver === 'express'
            ? 'The bodyParser option takes the options of express.json() and of express.text(), such as ' +
                "{ json: { limit: '1mb' }, text: { limit: '1mb' } }."
            : "The bodyParser option takes the options of @koa/bodyparser, such as { jsonLimit: '2mb' }.",
        ),
      );
    }
    // An option without a value, as one that depends on the environment, gives the parser its defaults.
    expect(() => create({ controllers: [], bodyParser: { json: undefined, text: {} } })).not.toThrow();
  });
});

describe('a JSON action on Koa whose server enables forms for every action', () => {
  @JsonController('/forms')
  class FormController {
    @Post('/')
    post(@Body() body: NameBody): unknown {
      return { name: body.name };
    }
  }

  const server = serve(() =>
    createKoaServer({ controllers: [FormController], bodyParser: { enableTypes: ['json', 'form'] } }),
  );

  it('still answers a form with a 415: forms are enabled by the options of the action', async () => {
    const response = await post(`${server.url}/forms`, 'name=Ada', 'application/x-www-form-urlencoded');
    expect(response.status).toBe(415);
  });
});

describe('a body parser that the application registers first', () => {
  @JsonController('/first')
  class FirstController {
    @Post('/')
    post(@Body() body: NameBody): unknown {
      return { length: body.name?.length ?? 0 };
    }
  }

  describe('on Express', () => {
    const server = serve(() => {
      const app = express();
      app.use(express.json({ limit: '1mb' }));
      return useExpressServer(app, { controllers: [FirstController] });
    });

    it('reads the body with its own limit', async () => {
      expect(await (await post(`${server.url}/first`, nameOf(150 * 1024))).json()).toEqual({ length: 150 * 1024 });
    });
  });

  describe('on Koa', () => {
    const server = serve(() => {
      const app = new Koa();
      app.silent = true;
      app.use(bodyParser({ jsonLimit: '1kb' }));
      return useKoaServer(app, { controllers: [FirstController] });
    });

    it('reads the body with its own limit', async () => {
      expect((await post(`${server.url}/first`, nameOf(2048))).status).toBe(413);
      expect(await (await post(`${server.url}/first`, nameOf(10))).json()).toEqual({ length: 10 });
    });
  });
});
