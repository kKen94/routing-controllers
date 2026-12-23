// The types of the openapi entry, with the strict settings of the library: the options of the server and of the
// document, the patches that @OpenAPI() and the operation option apply, and the 3.1 document that comes out.
import { Authorized, getMetadataArgsStorage, Get, JsonController } from '../../src/index.js';
import type { RoutingControllersOptions } from '../../src/index.js';
import { OpenAPI, ResponseSchema, routingControllersToSpec } from '../../src/openapi/index.js';
import type {
  DeepPartial,
  OpenApiDocument,
  OpenApiOptions,
  OpenApiRoute,
  OperationObject,
  OperationPatch,
  ParameterObject,
  SchemaObject,
  SecurityRequirementObject,
  SkippedAction,
} from '../../src/openapi/index.js';

class UserDto {
  declare name: string;
}

// Its instances come from Money.of().
class Money {
  declare readonly cents: number;

  private constructor() {}

  static of(cents: number): Money {
    return Object.assign(new Money(), { cents });
  }
}

// A patch written apart, as projects share them between controllers.
const withPagination: OperationPatch = (operation: OperationObject, route: OpenApiRoute): OperationObject => ({
  ...operation,
  parameters: [
    ...(operation.parameters ?? []),
    { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } } satisfies ParameterObject,
  ],
  'x-path': route.path,
});

@JsonController('/users')
@Authorized()
@OpenAPI({ security: [{ bearerAuth: [] }] })
@ResponseSchema('ErrorDto', { statusCode: 500 })
export class UsersController {
  @Get('/')
  @OpenAPI({ summary: 'List users', 'x-rate-limit': 10 })
  @OpenAPI(withPagination)
  @ResponseSchema(UserDto, { isArray: true, statusCode: 200, contentType: 'application/json', description: 'Users' })
  @ResponseSchema(String, { statusCode: '4XX' })
  @ResponseSchema(BigInt, { statusCode: 202 })
  list(): UserDto[] {
    return [];
  }

  // A class whose constructor is private is a class like any other.
  @Get('/balance')
  @ResponseSchema(Money)
  balance(): Money {
    return Money.of(500);
  }
}

export class Misplaced {
  // @ts-expect-error: @OpenAPI() goes on a controller or an action, not on a property.
  @OpenAPI({ summary: 'A property' })
  property = 1;

  // @ts-expect-error: @ResponseSchema() goes on a controller or an action, not on a property.
  @ResponseSchema(UserDto)
  response = 1;
}

export class WrongArguments {
  // @ts-expect-error: a patch is an operation or a function that returns one.
  @OpenAPI('List users')
  stringPatch(): void {}

  // @ts-expect-error: the summary of an operation is a string.
  @OpenAPI({ summary: 1 })
  numberSummary(): void {}

  // @ts-expect-error: a response schema is a class or the name of a schema.
  @ResponseSchema({ type: 'string' })
  objectSchema(): void {}

  // @ts-expect-error: isArray is a boolean.
  @ResponseSchema(UserDto, { isArray: 'yes' })
  stringIsArray(): void {}
}

const routing: RoutingControllersOptions = { controllers: [UsersController], routePrefix: '/api' };

const options: OpenApiOptions = {
  document: {
    openapi: '3.1.0',
    info: { title: 'Users', version: '1.0.0', 'x-owner': 'team', contact: { name: 'Team', 'x-chat': '#users' } },
    servers: [{ url: 'https://api.example.com' }],
    components: {
      schemas: { ErrorDto: { type: 'object', properties: { message: { type: 'string' } } } },
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
    tags: [{ name: 'Users', description: 'People' }],
  },
  schemas: { classes: [UserDto], classTransformerMetadataStorage: null, schemaNameField: 'schemaName' },
  operation: { responses: { '500': { description: 'Internal Server Error' } } },
  operationId: route => `${route.action.target.name}_${route.action.method}_${route.method}`,
  authorized: (roles: readonly string[]): SecurityRequirementObject[] => [{ bearerAuth: [...roles] }],
  onSkip: (skipped: SkippedAction) => {
    void skipped.reason;
  },
};

export const document: OpenApiDocument = routingControllersToSpec(routing, options);
export const schema: SchemaObject | undefined = document.components?.schemas?.UserDto;
export const partial: DeepPartial<OpenApiDocument> = { info: { title: 'Only a title' } };
export const securityList: OpenApiOptions = { authorized: [{ bearerAuth: [] }] };

// @ts-expect-error: the first argument is the options of the server, no longer the metadata storage of 5.0.1.
routingControllersToSpec(getMetadataArgsStorage(), routing);

// @ts-expect-error: the document of 5.0.1's third argument is the document option.
routingControllersToSpec(routing, options, { info: { title: 'API' } });

// @ts-expect-error: the operationId option returns a string.
export const numberId: OpenApiOptions = { operationId: () => 1 };

// @ts-expect-error: the document option has OpenAPI's shape, so a misspelled field is an error.
export const misspelled: OpenApiOptions = { document: { inf: { title: 'API' } } };

export const unknownScheme: OpenApiOptions = {
  document: {
    components: {
      securitySchemes: {
        // @ts-expect-error: a security scheme of an unknown type.
        key: { type: 'key' },
      },
    },
  },
};
