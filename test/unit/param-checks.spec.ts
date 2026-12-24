import { Type } from '@kken94/class-transformer';
import { IsInt, IsString, Min, ValidateNested } from '@kken94/class-validator';
import express from 'express';
import multer from 'multer';
import {
  AnyClass,
  Body,
  BodyParam,
  CookieParam,
  CookieParams,
  CurrentUser,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  HeaderParams,
  JsonController,
  Param,
  ParamConfigurationError,
  ParamProblem,
  Post,
  QueryParam,
  QueryParams,
  RawBody,
  Req,
  RoutingControllersOptions,
  Session,
  SessionParam,
  UploadedFile,
  UploadedFiles,
} from '../../src';
import { createExpressServer, useExpressServer } from '../../src/express';
import { defined } from '../utilities/defined';
import { listen } from '../utilities/listen';
import { hideReflectMetadata, recordParamTypes, withoutReflectMetadata } from '../utilities/reflect-metadata';

// The startup check of the parameters: a server whose parameters cannot be handled as declared does not start, and
// one error lists every such parameter with its fix.

/**
 * The problems that stop a server with these controllers from starting.
 */
function problemsOf(controllers: AnyClass[], options: RoutingControllersOptions = {}): ParamProblem[] {
  try {
    createExpressServer({ controllers, ...options });
    return [];
  } catch (error) {
    if (error instanceof ParamConfigurationError) return [...error.problems];
    throw error;
  }
}

function messagesOf(controllers: AnyClass[], options: RoutingControllersOptions = {}): string[] {
  return problemsOf(controllers, options).map(problem => problem.message);
}

describe('the startup check of the parameters', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  describe('parameters whose type is unknown (#42, #1204)', () => {
    it('stops the server when reflect-metadata is not loaded', () => {
      withoutReflectMetadata(() => {
        @JsonController()
        class PhotoController {
          @Get('/photos')
          list(@QueryParam('limit') limit: number): number {
            return limit;
          }
        }

        expect(problemsOf([PhotoController])).toEqual([
          {
            className: 'PhotoController',
            method: 'list',
            index: 0,
            decorator: "@QueryParam('limit')",
            message:
              'reflect-metadata is not loaded, so the type of the parameter is unknown: install it and make ' +
              "`import 'reflect-metadata'` the first import of the entry file, or give the decorator `{ type }`.",
          },
        ]);
      });
    });

    it('stops the server when reflect-metadata was loaded after the controllers', () => {
      const LateController = withoutReflectMetadata(() => {
        @JsonController()
        class LateController {
          @Get('/late')
          list(@QueryParam('limit') limit: number): number {
            return limit;
          }
        }
        return LateController;
      });

      expect(messagesOf([LateController])).toEqual([
        'reflect-metadata was loaded after the module of LateController, so the type of the parameter is unknown: ' +
          'make it the first import of the entry file, or run `node --import reflect-metadata`.',
      ]);
    });

    // The controllers have their types, but the class of a
    // parameter read from strings, such as the query string, was defined before reflect-metadata, so its properties
    // have none and their strings would reach the rules unconverted.
    it('stops the server when the module of a class read from strings was evaluated before reflect-metadata', () => {
      const restore = hideReflectMetadata();
      class EarlyPaging {
        @IsInt()
        @Min(1)
        limit: number;
      }
      restore();

      @JsonController()
      class PagedController {
        @Get('/paged')
        list(
          @QueryParams() paging: EarlyPaging,
          @HeaderParams() headers: EarlyPaging,
          @QueryParams({ type: EarlyPaging, validate: false }) unvalidated: unknown,
          @Body() body: EarlyPaging,
        ): unknown[] {
          return [paging, headers, unvalidated, body];
        }
      }

      // One problem for the class, with the first parameter that reads it from strings. A body is JSON, whose values
      // keep their types, so the class works there.
      expect(problemsOf([PagedController])).toEqual([
        {
          className: 'PagedController',
          method: 'list',
          index: 0,
          decorator: '@QueryParams()',
          message:
            'no types were recorded for the properties of EarlyPaging, so the strings of the request would reach ' +
            'them unconverted: the module of EarlyPaging was evaluated before reflect-metadata, or compiled ' +
            "without emitDecoratorMetadata. Make `import 'reflect-metadata'` the first import of the entry file, or " +
            'run `node --import reflect-metadata`; or give each property a `@Type()`, as those of a class with standard ' +
            'decorators need, which record no types.',
        },
      ]);
    });

    it('takes a class without recorded types whose properties all have a @Type(), and no other', () => {
      const restore = hideReflectMetadata();
      class Typed {
        @Type(() => Number)
        @IsInt()
        page: number;
      }
      class HalfTyped {
        @Type(() => Number)
        @IsInt()
        page: number;

        @IsInt()
        size: number;
      }
      restore();

      @JsonController()
      class TypedController {
        @Get('/')
        list(@QueryParams() typed: Typed, @QueryParams() half: HalfTyped): unknown {
          return { typed, half };
        }
      }

      const messages = messagesOf([TypedController]);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('no types were recorded for the properties of HalfTyped');
    });

    it('checks each class of the hierarchy of a class read from strings, as their modules may load apart', () => {
      const restore = hideReflectMetadata();
      class EarlyBase {
        @IsInt()
        page: number;
      }
      restore();
      class LateFilter extends EarlyBase {
        @IsString()
        keyword: string;
      }
      class LatePaging {
        @IsInt()
        limit: number;
      }

      @JsonController()
      class FilterController {
        @Get('/filtered')
        list(@QueryParams() filter: LateFilter, @QueryParams() paging: LatePaging): unknown[] {
          return [filter, paging];
        }
      }

      expect(messagesOf([FilterController]).map(message => message.split(',')[0])).toEqual([
        'no types were recorded for the properties of EarlyBase',
      ]);
    });

    it('stops the server when the compiler emitted no decorator metadata, as esbuild and tsx do', () => {
      // The decorators applied as a compiler without decorator metadata applies them.
      class UntypedController {
        list(limit: number): number {
          return limit;
        }
      }
      JsonController()(UntypedController);
      QueryParam('limit')(UntypedController.prototype, 'list', 0);
      Get('/untyped')(
        UntypedController.prototype,
        'list',
        defined(Object.getOwnPropertyDescriptor(UntypedController.prototype, 'list'), 'The descriptor of list'),
      );

      expect(messagesOf([UntypedController])).toEqual([
        'the compiler emitted no decorator metadata, so the type of the parameter is unknown (esbuild, tsx, swc ' +
          'without jsc.transform.decoratorMetadata, Babel without babel-plugin-transform-typescript-metadata, or Bun, ' +
          'Deno or Vitest without emitDecoratorMetadata): enable it, or give the decorator `{ type: X }`.',
      ]);
    });

    it('reports every typed decorator of a method without metadata, and not the parameters that need no type', () => {
      @JsonController()
      class StrippedController {
        @Post('/stripped/:id')
        save(
          @Param('id') id: number,
          @Body() body: object,
          @HeaderParam('x-tenant') tenant: string,
          @CookieParam('session') session: string,
          @Req() request: unknown,
        ): unknown[] {
          return [id, body, tenant, session, request];
        }
      }
      recordParamTypes(StrippedController.prototype, 'save');

      expect(problemsOf([StrippedController]).map(problem => problem.decorator)).toEqual([
        "@Param('id')",
        '@Body()',
        "@HeaderParam('x-tenant')",
        "@CookieParam('session')",
      ]);
    });

    it('never gives an override without metadata the types of the method it overrides', () => {
      class Base {
        @Get('/base')
        list(@QueryParam('limit') limit: number): unknown {
          return limit;
        }
      }
      // The override decorated as a compiler without decorator metadata decorates it.
      class Child extends Base {
        override list(name: unknown): unknown {
          return name;
        }
      }
      JsonController()(Child);
      QueryParam('name')(Child.prototype, 'list', 0);

      expect(problemsOf([Child]).map(problem => [problem.decorator, problem.message.split(',')[0]])).toEqual([
        ["@QueryParam('name')", 'the compiler emitted no decorator metadata'],
      ]);
    });

    it('accepts a method without metadata when every typed parameter gives its type', () => {
      class ExplicitController {
        list(limit: number, filter: object): unknown[] {
          return [limit, filter];
        }
      }
      JsonController()(ExplicitController);
      QueryParam('limit', { type: Number })(ExplicitController.prototype, 'list', 0);
      Body({ type: Object })(ExplicitController.prototype, 'list', 1);
      Get('/explicit')(
        ExplicitController.prototype,
        'list',
        defined(Object.getOwnPropertyDescriptor(ExplicitController.prototype, 'list'), 'The descriptor of list'),
      );

      expect(problemsOf([ExplicitController])).toEqual([]);
    });

    it('stops the server for a parameter typed as a function', () => {
      @JsonController()
      class CallbackController {
        @Get('/callback')
        list(@QueryParam('callback') callback: () => void): unknown {
          return callback;
        }
      }

      expect(messagesOf([CallbackController])).toEqual([
        'its type was recorded as Function, which a type-only import (`import type`) or a function type gives: ' +
          'import the class as a value, or give the decorator `{ type: X }`.',
      ]);
    });

    it('stops the server for a parameter of a type that TypeScript does not record', () => {
      @JsonController()
      class VoidController {
        @Get('/void')
        list(@QueryParam('nothing') nothing: undefined): unknown {
          return nothing;
        }
      }

      expect(messagesOf([VoidController])).toEqual([
        'TypeScript recorded no type for the parameter: give the decorator `{ type: X }`.',
      ]);
    });

    it('stops the server for a string of the client typed as Object, unless it is parsed as JSON', () => {
      interface Filter {
        keyword: string;
      }

      @JsonController()
      class ObjectController {
        @Get('/objects')
        list(
          @QueryParam('filter') filter: Filter,
          @HeaderParam('x-filter', { parse: true }) parsed: Filter,
          @BodyParam('options', { type: Object }) options: any,
          @SessionParam('user') user: any,
          @Body() body: any,
        ): unknown[] {
          return [filter, parsed, options, user, body];
        }
      }

      const problems = problemsOf([ObjectController]);

      // The session holds what the server stored, which is never parsed.
      expect(problems.map(problem => problem.decorator)).toEqual(["@QueryParam('filter')"]);
      expect(problems[0]?.message).toBe(
        'its type was recorded as Object, which parses the value as JSON: that is what TypeScript records for a ' +
          'union with undefined or null under strict, an interface, any or unknown. Write `name?: T` instead of ' +
          '`T | undefined`, or give the decorator `{ type: T }` (`{ type: Object }` or `parse: true` for JSON).',
      );
    });
  });

  describe('validation that would check nothing (#2)', () => {
    class Id {
      @IsInt()
      @Min(1)
      id: number;
    }

    it('stops the server for a class-typed route parameter, which is a string', () => {
      @JsonController()
      class IdController {
        @Get('/items/:id')
        find(@Param('id') id: Id): Id {
          return id;
        }
      }

      expect(messagesOf([IdController])).toEqual([
        'a route parameter is a string, which cannot become an instance of Id nor be validated: give it a type such ' +
          'as String or Number, or read the route parameters with @Params().',
      ]);
    });

    it('stops the server for a validated class when classTransformer is off, unless the parameter opts out', () => {
      @JsonController()
      class PlainController {
        @Post('/plain')
        save(@Body() body: Id, @QueryParams({ validate: false }) query: Id): unknown[] {
          return [body, query];
        }
      }

      expect(messagesOf([PlainController], { classTransformer: false })).toEqual([
        'it is validated against Id, but the classTransformer option of the server is false, so no instance is built ' +
          'and nothing would be validated: turn classTransformer on, or set `validate: false` on the parameter.',
      ]);
      expect(messagesOf([PlainController], { classTransformer: false, validation: false })).toEqual([]);
    });

    // With transformRequest: false the action receives the value of the request, not the instance that the whitelist
    // stripped, so the properties without rules would reach it.
    it('stops the server for a whitelist that cannot strip the value of an action with transformRequest: false', () => {
      @JsonController()
      class AccountController {
        @Post('/plain', { transformRequest: false })
        plain(@Body() body: Id, @QueryParams({ validate: false }) query: Id): unknown[] {
          return [body, query];
        }

        @Post('/forbidding', { transformRequest: false })
        forbidding(@Body({ validate: { forbidNonWhitelisted: true } }) body: Id): Id {
          return body;
        }

        @Post('/built')
        built(@Body() body: Id): Id {
          return body;
        }
      }

      expect(problemsOf([AccountController], { validation: { whitelist: true } })).toEqual([
        {
          className: 'AccountController',
          method: 'plain',
          index: 0,
          decorator: '@Body()',
          message:
            'with `transformRequest: false` the action receives the value of the request, which the whitelist ' +
            'does not strip, so the properties without rules in Id would reach it: set `forbidNonWhitelisted: ' +
            'true` to answer them with a 400, or remove `transformRequest: false` so that the action receives the ' +
            'stripped instance.',
        },
      ]);
      expect(messagesOf([AccountController])).toEqual([]);
    });
  });

  describe('header, cookie and session classes that forbid what they do not declare', () => {
    class Credentials {
      @IsString()
      authorization: string;
    }

    class Preferences {
      @IsString()
      theme: string;
    }

    it('stops the server, naming each parameter, as neither the client nor the application can leave the others out', () => {
      @JsonController()
      class BagController {
        @Get('/bags')
        bags(
          @HeaderParams() headers: Credentials,
          @CookieParams() cookies: Preferences,
          @QueryParams() query: Preferences,
          @Session({ validate: true }) session: Preferences,
        ): unknown[] {
          return [headers, cookies, query, session];
        }
      }
      const fix =
        'with `forbidNonWhitelisted` such requests would get a 400. Set `validate: { forbidNonWhitelisted: false }` ' +
        'on the parameter, so that the others are stripped instead.';

      expect(problemsOf([BagController], { validation: { whitelist: true, forbidNonWhitelisted: true } })).toEqual([
        {
          className: 'BagController',
          method: 'bags',
          index: 0,
          decorator: '@HeaderParams()',
          message:
            'Credentials declares only some of the headers, and every request has others, such as Host and ' +
            `User-Agent: ${fix}`,
        },
        {
          className: 'BagController',
          method: 'bags',
          index: 1,
          decorator: '@CookieParams()',
          message:
            'Preferences declares only some of the cookies, and a request can have others, such as those of the ' +
            `other applications of its domain: ${fix}`,
        },
        {
          className: 'BagController',
          method: 'bags',
          index: 3,
          decorator: '@Session()',
          message:
            'Preferences declares only some of the fields of the session, and every session has others of its own, ' +
            `such as cookie with express-session and isNew with koa-session: ${fix}`,
        },
      ]);
      expect(messagesOf([BagController], { validation: { whitelist: true } })).toEqual([]);
      expect(messagesOf([BagController], { validation: { forbidNonWhitelisted: true } })).toEqual([]);
    });

    // The session is validated only when its parameter asks for it, and the options of the parameter count too.
    it('stops the server for a session whose own options forbid the others', () => {
      @JsonController()
      class SessionController {
        @Get('/server')
        server(@Session() session: Preferences): unknown {
          return session;
        }

        @Get('/own')
        own(@Session({ validate: { whitelist: true, forbidNonWhitelisted: true } }) session: Preferences): unknown {
          return session;
        }
      }

      expect(problemsOf([SessionController])).toMatchObject([{ method: 'own', decorator: '@Session()' }]);
      expect(messagesOf([SessionController], { validation: { whitelist: true, forbidNonWhitelisted: true } })).toEqual([
        expect.stringContaining('fields of the session'),
      ]);
    });

    it('accepts the classes whose parameter lets the others through', () => {
      @JsonController()
      class BagController {
        @Get('/bags')
        bags(
          @HeaderParams({ validate: { forbidNonWhitelisted: false } }) headers: Credentials,
          @CookieParams({ validate: false }) cookies: Preferences,
          @Session({ validate: { forbidNonWhitelisted: false } }) session: Preferences,
        ): unknown[] {
          return [headers, cookies, session];
        }
      }

      expect(messagesOf([BagController], { validation: { whitelist: true, forbidNonWhitelisted: true } })).toEqual([]);
    });
  });

  describe('classes that forbidUnknownValues would reject (#40, #518)', () => {
    class Note {
      text: string;
    }

    it('stops the server for a validated class without rules, with the three fixes', () => {
      @JsonController()
      class NoteController {
        @Post('/notes')
        save(@Body() note: Note): Note {
          return note;
        }
      }

      expect(messagesOf([NoteController])).toEqual([
        'Note has no validation rules, so with forbidUnknownValues every request would get a 400 (unknownValue): ' +
          'add rules to Note, set `validate: false` on the parameter, or set ' +
          '`validation: { forbidUnknownValues: false }`.',
      ]);
      expect(messagesOf([NoteController], { validation: { forbidUnknownValues: false } })).toEqual([]);
      expect(messagesOf([NoteController], { validation: false })).toEqual([]);
    });

    // The upload decorators have no validate option: the fixes are those that the parameter can take.
    it('offers an upload of a class without rules only the fixes that its decorator has', () => {
      @JsonController()
      class AttachmentController {
        @Post('/attachments')
        attach(@UploadedFile('file') file: Note): Note {
          return file;
        }
      }
      // The upload module, which the server takes as an option of the driver.
      const withMulter = (options: RoutingControllersOptions): RoutingControllersOptions =>
        ({ multer, ...options }) as RoutingControllersOptions;

      expect(messagesOf([AttachmentController], withMulter({}))).toEqual([
        'Note has no validation rules, so with forbidUnknownValues every request would get a 400 (unknownValue): ' +
          'add rules to Note, or set `validation: { forbidUnknownValues: false }`.',
      ]);
      expect(messagesOf([AttachmentController], withMulter({ classTransformer: false }))).toEqual([
        'it is validated against Note, but the classTransformer option of the server is false, so no instance is ' +
          'built and nothing would be validated: turn classTransformer on, or declare the parameter with an ' +
          'interface, which is not validated.',
      ]);
    });

    it('accepts a class without rules on a parameter that is not validated', () => {
      @JsonController()
      class UncheckedController {
        @Post('/unchecked')
        save(@Body({ validate: false }) note: Note): Note {
          return note;
        }
      }

      expect(messagesOf([UncheckedController])).toEqual([]);
    });

    it('reports a class once, with the first parameter that uses it', () => {
      @JsonController()
      class TwiceController {
        @Post('/first')
        first(@Body() note: Note): Note {
          return note;
        }

        @Post('/second')
        second(@Body() note: Note): Note {
          return note;
        }
      }

      expect(problemsOf([TwiceController]).map(problem => problem.method)).toEqual(['first']);
    });

    it('stops the server for @ValidateNested() without a class for the value', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Order {
        @ValidateNested()
        address: Address;
      }

      @JsonController()
      class OrderController {
        @Post('/orders')
        save(@Body() order: Order): Order {
          return order;
        }
      }

      expect(messagesOf([OrderController])).toEqual([
        'Order.address has @ValidateNested() but no class for its value, which would stay a plain object and fail ' +
          'or skip its validation: add @Type(() => TheClass) to Order.address.',
      ]);
    });

    it('walks the nested classes and reports those without rules', () => {
      class Tag {
        label: string;
      }
      class Address {
        @IsString()
        street: string;

        @ValidateNested({ each: true })
        @Type(() => Tag)
        tags: Tag[];
      }
      class Order {
        @ValidateNested()
        @Type(() => Address)
        address: Address;
      }

      @JsonController()
      class NestedController {
        @Post('/nested')
        save(@Body() order: Order): Order {
          return order;
        }
      }

      // Order and Address have rules: @ValidateNested() is one.
      expect(messagesOf([NestedController])).toEqual([
        'Tag, the class of Address.tags, has no validation rules, so with forbidUnknownValues every request with a ' +
          'value for it would get a 400 (unknownValue): add rules to Tag, or set ' +
          '`validation: { forbidUnknownValues: false }`.',
      ]);
    });

    it('leaves out the built-in classes that @Type gives, and names a class without a name', () => {
      const [Anonymous] = [
        class {
          label: string;
        },
      ];
      class Event {
        @ValidateNested()
        @Type(() => Date)
        at: Date;

        @ValidateNested()
        @Type(() => Anonymous)
        tag: object;
      }

      @JsonController()
      class EventController {
        @Post('/events')
        save(@Body() event: Event): Event {
          return event;
        }
      }

      expect(messagesOf([EventController]).map(message => message.split(',')[0])).toEqual(['an anonymous class']);
    });

    it('accepts nested classes resolved by @Type, a discriminator, targetMaps or implicit conversion', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Company {
        @IsString()
        name: string;
      }
      class Home {
        @IsString()
        owner: string;
      }
      class Order {
        @IsString()
        reference: string;

        @ValidateNested()
        @Type(() => Address)
        typed: Address;

        @ValidateNested()
        @Type(() => Object, {
          discriminator: {
            property: 'kind',
            subTypes: [
              { name: 'company', value: Company },
              { name: 'home', value: Home },
            ],
          },
        })
        place: Company | Home;
      }
      class Mapped {
        @IsString()
        reference: string;

        @ValidateNested()
        address: Address;
      }

      @JsonController()
      class ResolvedController {
        @Post('/typed')
        typed(@Body() order: Order): Order {
          return order;
        }
      }

      @JsonController()
      class MappedController {
        @Post('/mapped')
        mapped(@Body() order: Mapped): Mapped {
          return order;
        }
      }

      expect(messagesOf([ResolvedController])).toEqual([]);
      expect(
        messagesOf([MappedController], {
          plainToInstanceOptions: { targetMaps: [{ target: Mapped, properties: { address: Address } }] },
        }),
      ).toEqual([]);
      expect(messagesOf([MappedController], { plainToInstanceOptions: { enableImplicitConversion: true } })).toEqual(
        [],
      );
      expect(messagesOf([MappedController])).toHaveLength(1);
    });

    it('finds no class by implicit conversion while reflect-metadata is not loaded, though the parameter names its own', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Order {
        @ValidateNested()
        address: Address;
      }

      withoutReflectMetadata(() => {
        @JsonController()
        class OrderController {
          @Post('/orders')
          save(@Body({ type: Order }) order: Order): Order {
            return order;
          }
        }

        expect(
          messagesOf([OrderController], { plainToInstanceOptions: { enableImplicitConversion: true } }).map(
            message => message.split(',')[0],
          ),
        ).toEqual(['Order.address has @ValidateNested() but no class for its value']);
      });
    });

    it('does not trust implicit conversion for a collection or an object type, which name no class', () => {
      class Line {
        @IsString()
        sku: string;
      }
      class Cart {
        @ValidateNested({ each: true })
        lines: Line[];

        @ValidateNested({ each: true })
        extras: Set<Line>;

        @ValidateNested({ each: true })
        gifts: Map<string, Line>;

        @ValidateNested()
        first: { sku: string };
      }

      @JsonController()
      class CartController {
        @Post('/carts')
        save(@Body() cart: Cart): Cart {
          return cart;
        }
      }

      expect(messagesOf([CartController], { plainToInstanceOptions: { enableImplicitConversion: true } })).toEqual(
        ['lines', 'extras', 'gifts', 'first'].map(
          property =>
            `Cart.${property} has @ValidateNested() but no class for its value, which would stay a plain object and ` +
            `fail or skip its validation: add @Type(() => TheClass) to Cart.${property}.`,
        ),
      );
    });

    it('trusts a type function that needs the value to choose the class, which startup cannot give it', () => {
      class Card {
        @IsString()
        number: string;
      }
      const methods: Record<string, typeof Card> = { card: Card };
      class Payment {
        @IsString()
        reference: string;

        // The value decides the class: at startup there is none, and the function throws.
        @ValidateNested()
        @Type(options => defined(methods[(options?.object as { kind: string }).kind.toLowerCase()], 'The class'))
        method: Card;

        // Or gives no class.
        @ValidateNested()
        @Type(options => methods[String((options?.object as { kind?: string }).kind)] as typeof Card)
        fallback: Card;
      }

      @JsonController()
      class PaymentController {
        @Post('/payments')
        pay(@Body() payment: Payment): Payment {
          return payment;
        }
      }

      expect(messagesOf([PaymentController])).toEqual([]);
    });

    it('reports a nested property that targetMaps does not map, as it builds no class for it', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Shipment {
        @IsString()
        reference: string;

        @ValidateNested()
        address: Address;
      }

      @JsonController()
      class ShipmentController {
        @Post('/shipments')
        ship(@Body() shipment: Shipment): Shipment {
          return shipment;
        }
      }

      expect(
        messagesOf([ShipmentController], {
          plainToInstanceOptions: { targetMaps: [{ target: Shipment, properties: { origin: Address } }] },
        }),
      ).toEqual([
        'Shipment.address has @ValidateNested() but no class for its value, which would stay a plain object and fail ' +
          'or skip its validation: add @Type(() => TheClass) to Shipment.address.',
      ]);
    });

    it('reads every map of a class in targetMaps, the last that names a property winning', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Unchecked {}
      class Shipment {
        @IsString()
        reference: string;

        @ValidateNested()
        address: Address;

        @ValidateNested()
        origin: Address;
      }

      @JsonController()
      class ShipmentController {
        @Post('/shipments')
        ship(@Body() shipment: Shipment): Shipment {
          return shipment;
        }
      }

      expect(
        messagesOf([ShipmentController], {
          plainToInstanceOptions: {
            targetMaps: [
              { target: Shipment, properties: { address: Unchecked } },
              { target: Shipment, properties: { address: Address, origin: Address } },
            ],
          },
        }),
      ).toEqual([]);
      // The other way round, the class without rules is the one that class-transformer builds.
      expect(
        messagesOf([ShipmentController], {
          plainToInstanceOptions: {
            targetMaps: [
              { target: Shipment, properties: { address: Address, origin: Address } },
              { target: Shipment, properties: { address: Unchecked } },
            ],
          },
        }),
      ).toEqual([
        'Unchecked, the class of Shipment.address, has no validation rules, so with forbidUnknownValues every request ' +
          'with a value for it would get a 400 (unknownValue): add rules to Unchecked, or set ' +
          '`validation: { forbidUnknownValues: false }`.',
      ]);
    });

    it('reads only the own keys of a map in targetMaps, as class-transformer does', () => {
      class Address {
        @IsString()
        street: string;
      }
      class Shipment {
        @IsString()
        reference: string;

        @ValidateNested()
        address: Address;
      }

      @JsonController()
      class ShipmentController {
        @Post('/shipments')
        ship(@Body() shipment: Shipment): Shipment {
          return shipment;
        }
      }

      const inherited = Object.create({ address: Address }) as Record<string, typeof Address>;
      expect(
        messagesOf([ShipmentController], {
          plainToInstanceOptions: { targetMaps: [{ target: Shipment, properties: inherited }] },
        }),
      ).toEqual([
        'Shipment.address has @ValidateNested() but no class for its value, which would stay a plain object and fail ' +
          'or skip its validation: add @Type(() => TheClass) to Shipment.address.',
      ]);
    });

    it('walks a class that nests itself once', () => {
      class Category {
        @IsString()
        name: string;

        @ValidateNested()
        @Type(() => Category)
        parent: Category;
      }

      @JsonController()
      class CategoryController {
        @Post('/categories')
        save(@Body() category: Category): Category {
          return category;
        }
      }

      expect(messagesOf([CategoryController])).toEqual([]);
    });
  });

  describe('raw bodies', () => {
    it('stops the server for a parameter that cannot take the bytes, and says how to read a text', () => {
      class PaymentEvent {
        @IsString()
        id: string;
      }

      @JsonController('/webhooks')
      class WebhookController {
        @Post('/text')
        text(@RawBody() raw: string): unknown {
          return raw;
        }

        @Post('/event')
        event(@RawBody() raw: PaymentEvent): unknown {
          return raw;
        }
      }

      const messageFor = (type: string): string =>
        `the raw body is a Buffer, which is not an instance of ${type}: declare the parameter as a Buffer or a ` +
        "Uint8Array, and read a text from the Buffer with toString('utf8').";
      expect(problemsOf([WebhookController])).toEqual([
        {
          className: 'WebhookController',
          method: 'text',
          index: 0,
          decorator: '@RawBody()',
          message: messageFor('String'),
        },
        {
          className: 'WebhookController',
          method: 'event',
          index: 0,
          decorator: '@RawBody()',
          message: messageFor('PaymentEvent'),
        },
      ]);
    });

    it('accepts the types of the bytes, and those that tell nothing of the value', () => {
      @JsonController('/webhooks')
      class WebhookController {
        @Post('/buffer')
        buffer(@RawBody() raw: Buffer, @RawBody() bytes: Uint8Array): unknown {
          return [raw, bytes];
        }

        // Object is recorded for these, and Function for a type that is only imported as a type.
        @Post('/unknown')
        unknown(
          @RawBody() raw: unknown,
          @RawBody() union: Buffer | undefined,
          @RawBody() imported: () => void,
        ): unknown {
          return [raw, union, imported];
        }
      }
      const UntypedController = withoutReflectMetadata(() => {
        @JsonController('/untyped')
        class UntypedController {
          @Post('/')
          untyped(@RawBody() raw: Buffer): unknown {
            return raw;
          }
        }
        return UntypedController;
      });

      expect(messagesOf([WebhookController, UntypedController])).toEqual([]);
    });

    it('stops the server for an upload on the same action, which would read the body too', () => {
      @JsonController('/imports')
      class ImportController {
        @Post('/file')
        file(@RawBody() raw: Buffer, @UploadedFile('file') file: unknown): unknown {
          return [raw, file];
        }

        @Post('/files')
        files(@UploadedFiles('files') files: unknown[], @RawBody() raw: Buffer): unknown {
          return [raw, files];
        }
      }

      const message =
        'the action also has @UploadedFile() or @UploadedFiles(), and each of them reads the whole body: receive the ' +
        'files with another action.';
      expect(problemsOf([ImportController], { multer } as RoutingControllersOptions)).toEqual([
        { className: 'ImportController', method: 'file', index: 0, decorator: '@RawBody()', message },
        { className: 'ImportController', method: 'files', index: 1, decorator: '@RawBody()', message },
      ]);
    });
  });

  describe('checkers that the server lacks', () => {
    it('stops the server for @CurrentUser() without a currentUserChecker', () => {
      @JsonController()
      class ProfileController {
        @Get('/me')
        me(@CurrentUser() user: unknown): unknown {
          return user;
        }
      }

      expect(messagesOf([ProfileController])).toEqual([
        '@CurrentUser() needs the currentUserChecker option of the server.',
      ]);
      expect(messagesOf([ProfileController], { currentUserChecker: () => ({ id: 1 }) })).toEqual([]);
    });
  });

  describe('the error', () => {
    it('lists every problem in one message, naming the class that declares an inherited action', () => {
      class Base {
        @Post('/items')
        save(@Body() note: { text: string }, @QueryParam('callback') callback: () => void): unknown[] {
          return [note, callback];
        }
      }

      @JsonController('/children')
      class Child extends Base {
        @Get('/session')
        session(@Session() session: unknown, @CurrentUser() user: unknown): unknown[] {
          return [session, user];
        }
      }

      let error: ParamConfigurationError | undefined;
      try {
        createExpressServer({ controllers: [Child] });
      } catch (thrown) {
        error = thrown as ParamConfigurationError;
      }

      expect(error).toBeInstanceOf(ParamConfigurationError);
      expect(error).toBeInstanceOf(TypeError);
      expect(error?.name).toBe('ParamConfigurationError');
      expect(error?.problems).toHaveLength(2);
      expect(error?.message).toBe(
        [
          '2 parameters of the controllers cannot be handled:',
          '- Child.session, parameter 1 (@CurrentUser()): @CurrentUser() needs the currentUserChecker option of ' +
            'the server.',
          "- Child.save, parameter 1 (@QueryParam('callback')), declared in Base: its type was recorded as " +
            'Function, which a type-only import (`import type`) or a function type gives: import the class as a ' +
            'value, or give the decorator `{ type: X }`.',
        ].join('\n'),
      );
    });

    it('registers no route of any controller', async () => {
      @JsonController()
      class FineController {
        @Get('/fine')
        fine(): string {
          return 'fine';
        }
      }

      @JsonController()
      class BrokenController {
        @Get('/broken')
        broken(@QueryParam('callback') callback: () => void): unknown {
          return callback;
        }
      }

      const app = express();
      expect(() => useExpressServer(app, { controllers: [FineController, BrokenController] })).toThrow(
        ParamConfigurationError,
      );

      const server = await listen(app);
      try {
        const response = await fetch(`${server.url}/fine`);
        expect(response.status).toBe(404);
      } finally {
        await server.close();
      }
    });
  });
});
