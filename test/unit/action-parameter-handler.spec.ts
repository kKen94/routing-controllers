import { ActionParameterHandler } from '../../src/driver/action-parameter-handler';
import { IsBoolean, IsString, MinLength } from '@kken94/class-validator';
import {
  AnyClass,
  Body,
  BodyParam,
  CookieParam,
  CookieParams,
  CurrentUser,
  CurrentUserCheckerNotDefinedError,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  HeaderParams,
  JsonController,
  Param,
  ParameterParseJsonError,
  ParamMetadata,
  ParamNormalizationError,
  ParamRequiredError,
  Params,
  ParamValidationError,
  Post,
  QueryParam,
  QueryParams,
  SessionParam,
  UploadedFile,
} from '../../src';
import type { RoutingControllersOptions } from '../../src';
import { ExpressDriver } from '../../src/express';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

describe('ActionParameterHandler', () => {
  const driver = new ExpressDriver();
  const actionParameterHandler = new ActionParameterHandler(driver);

  beforeEach(() => getMetadataArgsStorage().reset());

  // The parameter as the server builds it, from a controller with one action.
  function paramOf(controller: AnyClass, options: RoutingControllersOptions = {}): ParamMetadata {
    return defined(actionsOf(controller, options)[0]?.params[0], 'The first parameter');
  }

  function stringParam(required: boolean): ParamMetadata {
    @JsonController()
    class ProductController {
      @Get('/products/:uuid')
      getProduct(@Param('uuid', { required }) uuid: string): string {
        return uuid;
      }
    }
    return paramOf(ProductController);
  }

  function numberParam(required: boolean): ParamMetadata {
    @JsonController()
    class ProductController {
      @Get('/products/:id')
      getProduct(@Param('id', { required }) id: number): number {
        return id;
      }
    }
    return paramOf(ProductController);
  }

  describe('positive', () => {
    it('handle - should process string parameters', async () => {
      const action = { request: { params: { uuid: '0b5ec98f-e26d-4414-b798-dcd35a5ef859' } }, response: {} };

      await expect(actionParameterHandler.handle(action, stringParam(false))).resolves.toBe(action.request.params.uuid);
    });

    it('handle - should process string parameters, returns empty if a given string is empty', async () => {
      const action = { request: { params: { uuid: '' } }, response: {} };

      await expect(actionParameterHandler.handle(action, stringParam(false))).resolves.toBe('');
    });

    it('handle - should process number parameters', async () => {
      const action = { request: { params: { id: 10000 } }, response: {} };

      await expect(actionParameterHandler.handle(action, numberParam(false))).resolves.toBe(10000);
    });

    it('handle - should convert number parameters given as strings', async () => {
      const action = { request: { params: { id: '42' } }, response: {} };

      await expect(actionParameterHandler.handle(action, numberParam(false))).resolves.toBe(42);
    });

    it('handle - undefined on empty object provided', async () => {
      const action = { request: { params: {} }, response: {} };

      await expect(actionParameterHandler.handle(action, numberParam(false))).resolves.toBeUndefined();
    });

    it('handle - null provided', async () => {
      const action = { request: { params: { id: null } }, response: {} };

      await expect(actionParameterHandler.handle(action, numberParam(true))).rejects.toThrow(
        /^Parameter "id" is required\.$/,
      );
    });
  });

  describe('negative', () => {
    // A body parser may give objects without a prototype, as `qs` does with `plainObjects`: they are no number either.
    it('handle - rejects an object without a prototype for a parameter of one value', async () => {
      const id = Object.assign(Object.create(null) as Record<string, unknown>, { $gt: 0 });
      const action = { request: { params: { id } }, response: {} };

      await expect(actionParameterHandler.handle(action, numberParam(false))).rejects.toThrow(ParamNormalizationError);
    });

    it('handle - rejects, instead of throwing, when the driver cannot read the request', async () => {
      @JsonController()
      class ProfileController {
        @Get('/profile')
        profile(@SessionParam('user') user: string): string {
          return user;
        }
      }
      // A request without a session, which no session middleware set: the driver throws.
      const action = { request: {}, response: {} };

      const handled = actionParameterHandler.handle(action, paramOf(ProfileController));

      expect(handled).toBeInstanceOf(Promise);
      await expect(handled).rejects.toThrow(TypeError);
      await expect(handled).rejects.toThrow(
        new TypeError(
          '@SessionParam() reads the session of the request, which no session middleware set: register one, such as ' +
            'express-session or koa-session, before the routes.',
        ),
      );
    });

    it('handle - rejects a value that is not JSON, naming the parameter or else its decorator', async () => {
      @JsonController()
      class FilterController {
        @Get('/filter')
        filter(@QueryParam('filter', { parse: true }) filter: unknown): unknown {
          return filter;
        }

        @Get('/filters')
        filters(@QueryParams({ type: Object }) filters: unknown): unknown {
          return filters;
        }
      }
      const [filter, filters] = actionsOf(FilterController).map(action => action.params[0]);

      const named = await actionParameterHandler
        .handle({ request: { query: { filter: '{oops' } }, response: {} }, defined(filter, 'The parameter'))
        .catch((e: unknown) => e);
      const unnamed = await actionParameterHandler
        .handle({ request: { query: '{oops' }, response: {} }, defined(filters, 'The parameter'))
        .catch((e: unknown) => e);

      expect(named).toBeInstanceOf(ParameterParseJsonError);
      // The message never quotes the value, which is raw input; the parse error is the cause.
      expect((named as Error).message).toBe('Given parameter filter is invalid: its value is not valid JSON.');
      expect((named as Error).cause).toBeInstanceOf(SyntaxError);
      expect((unnamed as Error).message).toBe(
        'Given parameter @QueryParams() is invalid: its value is not valid JSON.',
      );
    });

    it('handle - rejects a string that is not a number for a number parameter', async () => {
      const action = { request: { params: { id: 'ten' } }, response: {} };

      const error = await actionParameterHandler.handle(action, numberParam(false)).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ParamNormalizationError);
      expect((error as Error).name).toBe('ParamNormalizationError');
      expect((error as Error).message).toBe('Given parameter id is invalid: its value cannot be parsed into number.');
    });

    it('handle - rejects @CurrentUser() when the driver has no currentUserChecker', async () => {
      @JsonController()
      class ProfileController {
        @Get('/me')
        me(@CurrentUser() user: unknown): unknown {
          return user;
        }
      }

      await expect(
        actionParameterHandler.handle({ request: {}, response: {} }, paramOf(ProfileController)),
      ).rejects.toBeInstanceOf(CurrentUserCheckerNotDefinedError);
    });

    it('handle - throws error if the parameter is required, type file provided', async () => {
      @JsonController()
      class UploadController {
        @Get('/upload')
        upload(@UploadedFile('uuid', { required: true }) file: any): unknown {
          return file;
        }
      }
      const action = { request: {}, response: {} };

      const error = (await actionParameterHandler
        .handle(action, paramOf(UploadController))
        .catch((e: unknown) => e)) as ParamRequiredError;

      expect(error).toBeInstanceOf(ParamRequiredError);
      expect(error.httpCode).toBe(400);
      expect(error.name).toBe('ParamRequiredError');
      expect(error.message).toBe('Uploaded file "uuid" is required.');
    });
  });

  describe('conversions', () => {
    // The value of the parameter of the action that the request gives.
    function handle(param: ParamMetadata, request: Record<string, unknown>): Promise<unknown> {
      return actionParameterHandler.handle({ request, response: {} }, param);
    }

    it('converts a JSON number to a Date, and rejects a number that is no date', async () => {
      @JsonController()
      class EventController {
        @Post('/events')
        create(@BodyParam('when') when: Date): Date {
          return when;
        }
      }
      const param = paramOf(EventController);

      await expect(handle(param, { body: { when: 0 } })).resolves.toEqual(new Date(0));
      await expect(handle(param, { body: { when: 1e300 } })).rejects.toBeInstanceOf(ParamNormalizationError);
    });

    // A body parser of the application may revive dates: a valid Date already has the declared type.
    it('keeps a Date that a parser made, and rejects an invalid one', async () => {
      @JsonController()
      class EventController {
        @Post('/events')
        create(@BodyParam('when') when: Date): Date {
          return when;
        }
      }
      const param = paramOf(EventController);
      const when = new Date(0);

      await expect(handle(param, { body: { when } })).resolves.toBe(when);
      await expect(handle(param, { body: { when: new Date(Number.NaN) } })).rejects.toBeInstanceOf(
        ParamNormalizationError,
      );
    });

    it('rejects an empty string for a number, which would otherwise become 0', async () => {
      await expect(handle(numberParam(false), { params: { id: '' } })).rejects.toBeInstanceOf(ParamNormalizationError);
    });

    it('converts the strings that mean a boolean, and rejects the others', async () => {
      @JsonController()
      class FlagController {
        @Get('/flags')
        flags(@QueryParam('on') on: boolean): boolean {
          return on;
        }
      }
      const param = paramOf(FlagController);

      for (const [value, expected] of [
        ['true', true],
        ['1', true],
        ['', true],
        ['false', false],
        ['0', false],
      ] as const) {
        await expect(handle(param, { query: { on: value } })).resolves.toBe(expected);
      }
      const error = await handle(param, { query: { on: 'maybe' } }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ParamNormalizationError);
      expect((error as Error).message).toBe('Given parameter on is invalid: its value cannot be parsed into boolean.');
    });

    // A name without a value in the query string, such as `?debug`, is a flag. Anywhere else, such as `on=` in a form,
    // an empty header or a value of the session, the empty string is no boolean.
    it('takes the empty string as true from the query string only', async () => {
      class Flags {
        @IsBoolean()
        on: boolean;
      }

      @JsonController()
      class FlagController {
        @Post('/flags/:on')
        flags(
          @QueryParam('on') query: boolean,
          @QueryParams() queries: Flags,
          @BodyParam('on') body: boolean,
          @Param('on', { required: false }) param: boolean,
          @Params() params: Flags,
          @HeaderParam('on') header: boolean,
          @HeaderParams() headers: Flags,
          @CookieParam('on') cookie: boolean,
          @CookieParams() cookies: Flags,
          @SessionParam('on') session: boolean,
        ): unknown[] {
          return [query, queries, body, param, params, header, headers, cookie, cookies, session];
        }
      }
      const [query, queries, ...others] = defined(actionsOf(FlagController)[0], 'The action').params;
      const request = {
        query: { on: '' },
        body: { on: '' },
        params: { on: '' },
        headers: { on: '', cookie: 'on=' },
        session: { on: '' },
      };

      await expect(handle(defined(query, 'The parameter'), request)).resolves.toBe(true);
      await expect(handle(defined(queries, 'The parameter'), request)).resolves.toEqual(
        Object.assign(new Flags(), { on: true }),
      );
      expect(others).toHaveLength(8);
      for (const param of others) {
        const error = await handle(param, request).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ParamNormalizationError);
        expect((error as Error).message).toBe(
          'Given parameter on is invalid: its value cannot be parsed into boolean.',
        );
      }
    });

    // The parsers of the query, the route, the headers and the cookies make lists of strings: an object among the
    // items, as the extended query parser makes of `ids[0][$ne]=x`, would reach a database query as an operator.
    it('rejects an object or a list among the items of an untyped array from the route, a header or the query', async () => {
      @JsonController()
      class ListController {
        @Get('/lists/:ids')
        list(@Param('ids') ids: string[], @HeaderParam('x-ids') headers: string[], @QueryParam('ids') query: string[]) {
          return [ids, headers, query];
        }
      }
      const [param, header, query] = defined(actionsOf(ListController)[0], 'The action').params;

      for (const [item, request] of [
        [param, { params: { ids: ['a', { $ne: 'x' }] } }],
        [header, { headers: { 'x-ids': ['a', ['b']] } }],
        [query, { query: { ids: [{ $ne: 'x' }] } }],
        // An object without a prototype, as `qs` makes them with `plainObjects`.
        [query, { query: { ids: [Object.assign(Object.create(null) as object, { $ne: 'x' })] } }],
      ] as const) {
        const error = await handle(defined(item, 'The parameter'), request).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ParamNormalizationError);
        expect((error as Error).message).toMatch(/its value cannot be parsed into array\.$/);
      }
      await expect(handle(defined(query, 'The parameter'), { query: { ids: ['a', 'b'] } })).resolves.toEqual([
        'a',
        'b',
      ]);
    });

    it('keeps the items of an untyped array from a JSON body as they are', async () => {
      @JsonController()
      class ListController {
        @Post('/lists')
        list(@BodyParam('ids') ids: unknown[]): unknown[] {
          return ids;
        }
      }
      const items = ['a', 1, { id: 2 }, ['b']];

      await expect(handle(paramOf(ListController), { body: { ids: items } })).resolves.toBe(items);
    });

    it('gives a required @CurrentUser() the user of the currentUserChecker', async () => {
      @JsonController()
      class ProfileController {
        @Get('/me')
        me(@CurrentUser({ required: true }) user: unknown): unknown {
          return user;
        }
      }
      const checkedDriver = new ExpressDriver();
      checkedDriver.currentUserChecker = () => ({ name: 'Ada' });

      await expect(
        new ActionParameterHandler(checkedDriver).handle({ request: {}, response: {} }, paramOf(ProfileController)),
      ).resolves.toEqual({ name: 'Ada' });
    });

    describe('array parameters of a class', () => {
      class Tag {
        @IsString()
        @MinLength(2)
        label: string;
      }

      function tagsParam(options: RoutingControllersOptions = {}): ParamMetadata {
        @JsonController()
        class TagController {
          @Post('/tags')
          tags(@Body({ type: Tag }) tags: Tag[]): Tag[] {
            return tags;
          }
        }
        return paramOf(TagController, options);
      }

      function tagParam(options: RoutingControllersOptions = {}): ParamMetadata {
        @JsonController()
        class TagController {
          @Get('/tags')
          tags(@QueryParam('tag', { type: Tag, isArray: true }) tags: Tag[]): Tag[] {
            return tags;
          }
        }
        return paramOf(TagController, options);
      }

      it('gives a single value, such as one query parameter, as a list of one', async () => {
        const tags = await handle(tagParam(), { query: { tag: JSON.stringify({ label: 'news' }) } });

        expect(tags).toEqual([{ label: 'news' }]);
        expect((tags as unknown[])[0]).toBeInstanceOf(Tag);
        await expect(handle(tagParam(), { query: { tag: JSON.stringify({ label: 'n' }) } })).rejects.toBeInstanceOf(
          ParamValidationError,
        );
      });

      it('builds the instances without validating them when the validation is off', async () => {
        const tags = await handle(tagsParam({ validation: false }), { body: [{ label: 'n' }] });

        expect(tags).toEqual([{ label: 'n' }]);
        expect((tags as unknown[])[0]).toBeInstanceOf(Tag);
      });

      it('gives the plain items when class-transformer is off', async () => {
        const items = [{ label: 'n' }];
        const tags = await handle(tagsParam({ classTransformer: false, validation: false }), { body: items });

        expect(tags).toBe(items);
      });
    });
  });
});
