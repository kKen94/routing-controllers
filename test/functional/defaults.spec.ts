import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { getMetadataArgsStorage } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';

describe.each(drivers)('defaults on %s', (_driver, create) => {
  const defaultUndefinedResultCode = 204;
  const defaultNullResultCode = 404;

  @Controller()
  class DefaultsController {
    @Get('/voidfunc')
    voidFunc(): void {
      // Empty
    }

    @Get('/promisevoidfunc')
    promiseVoidFunc(): Promise<void> {
      return Promise.resolve();
    }

    @Get('/paramfunc')
    paramFunc(@QueryParam('x') x: number): unknown {
      return {
        foo: 'bar',
        x,
      };
    }

    @Get('/nullfunc')
    nullFunc(): null {
      return null;
    }

    @Get('/overridefunc')
    @OnUndefined(406)
    overrideFunc(): void {
      // Empty
    }

    @Get('/overrideparamfunc')
    overrideParamFunc(@QueryParam('x', { required: false }) x: number): unknown {
      return {
        foo: 'bar',
        x,
      };
    }
  }

  const server = serve(() =>
    create({
      controllers: [DefaultsController],
      defaults: {
        nullResultCode: defaultNullResultCode,
        undefinedResultCode: defaultUndefinedResultCode,
        paramOptions: {
          required: true,
        },
      },
    }),
  );

  it('should return undefinedResultCode from defaults config for void function', async () => {
    expect((await fetch(`${server.url}/voidfunc`)).status).toBe(defaultUndefinedResultCode);
  });

  it('should return undefinedResultCode from defaults config for promise void function', async () => {
    expect((await fetch(`${server.url}/promisevoidfunc`)).status).toBe(defaultUndefinedResultCode);
  });

  it('should return 400 from required paramOptions', async () => {
    expect((await fetch(`${server.url}/paramfunc`)).status).toBe(400);
    expect((await fetch(`${server.url}/paramfunc?x=1`)).status).toBe(200);
  });

  it('should return nullResultCode from defaults config', async () => {
    expect((await fetch(`${server.url}/nullfunc`)).status).toBe(defaultNullResultCode);
  });

  it('should return status code from OnUndefined annotation', async () => {
    expect((await fetch(`${server.url}/overridefunc`)).status).toBe(406);
  });

  it('should mark arg optional from QueryParam annotation', async () => {
    expect((await fetch(`${server.url}/overrideparamfunc`)).status).toBe(200);
  });
});

// The defaults of one server stay its own: they were once written into the shared metadata, which a second server read.
describe.each(drivers)('two servers with different paramOptions defaults on %s', (_driver, create) => {
  @Controller()
  class SearchController {
    @Get('/search')
    search(@QueryParam('q') q: string): string {
      return q ?? 'none';
    }
  }

  const optional = serve(() =>
    create({ controllers: [SearchController], defaults: { paramOptions: { required: false } } }),
  );
  const required = serve(() =>
    create({ controllers: [SearchController], defaults: { paramOptions: { required: true } } }),
  );

  it('applies to each server its own defaults', async () => {
    expect((await fetch(`${optional.url}/search`)).status).toBe(200);
    expect((await fetch(`${required.url}/search`)).status).toBe(400);
    const searchParam = getMetadataArgsStorage().params.find(param => param.object === SearchController.prototype);
    expect(searchParam).toBeDefined();
    expect(searchParam?.required).toBeUndefined();
  });
});
