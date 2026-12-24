# OpenAPI

How to make the OpenAPI document of a server from its options, describe its responses, and convert it for the tools that
read OpenAPI 3.0 only. The rules of your classes become the schemas, as the
[JSON Schema guide](https://github.com/kKen94/class-validator/blob/main/docs/json-schema.md) of class-validator says.

`@kken94/routing-controllers/openapi` writes the OpenAPI 3.1 document of the routes that a server registers. It derives
from [routing-controllers-openapi](https://github.com/epiphone/routing-controllers-openapi) 5.0.1 by Aleksi Pekkala,
under the MIT License: see [LICENSE](../LICENSE). Its schemas come from
[`@kken94/class-validator/json-schema`](https://github.com/kKen94/class-validator/blob/main/docs/json-schema.md), and
its only dependency is path-to-regexp 8, the route parser of Express 5 and @koa/router.

`routingControllersToSpec` takes the options of the server, and documents what the server registers from them: the
listed controllers, their inherited actions, the route prefix and `defaults.paramOptions`:

```typescript
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { routingControllersToSpec } from '@kken94/routing-controllers/openapi';

const document = routingControllersToSpec(serverOptions, {
  document: {
    info: { title: 'Shop', version: '1.2.0' },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  },
  authorized: [{ bearer: [] }],
});

writeFileSync('openapi.json', JSON.stringify(document, null, 2));
```

Each action gives an operation, with its parameters, its request body and its response, and the classes they use give
the component schemas. A class of `@QueryParams()`, or of another decorator that reads a whole object, gives one
parameter for each of its properties, under the name that the client sends. The paths are the
[routes that the servers register](controllers.md#base-routes-and-slashes): `@Get('/list')` in
`@JsonController('/users/')` is the path `/users/list`, `@Get()` there `/users/`, and `@Get()` in `@JsonController()`
the root, `/`. `@OpenAPI()` changes the operations of a controller or of an action, and `@ResponseSchema()` describes a
response:

```typescript
import { Get, JsonController, Param } from '@kken94/routing-controllers';
import { OpenAPI, ResponseSchema } from '@kken94/routing-controllers/openapi';

@JsonController('/products')
@OpenAPI({ tags: ['Catalog'] })
export class ProductController {
  @Get('/:id')
  @OpenAPI({ summary: 'Read a product', description: 'Answers 404 when the product does not exist.' })
  @ResponseSchema(ProductDto)
  @ResponseSchema(ErrorDto, { statusCode: 404, description: 'No such product' })
  getOne(@Param('id') id: number): ProductDto {
    return catalog.find(id);
  }
}
```

The operationId of an action is `${Controller}.${method}`, here `ProductController.getOne`. Its summary is the method
name in words (`Get one`), and its tag the class name without `Controller`, unless `@OpenAPI()` says otherwise.

Parameter types come from the same place as for the server: the decorator metadata that reflect-metadata reads, or the
`type` option. Load reflect-metadata before the module that generates the document, as you do for the server: when the
type of a parameter is unknown, `routingControllersToSpec` throws a `ParamConfigurationError`, as the server does at
startup.

A parameter with a [schema](validation.md#standard-schema) is described by the JSON Schema of its validator, when its
library gives one through Standard JSON Schema, as zod does, and by an open schema otherwise; the bags, such as
`@QueryParams()`, give one parameter per property of an object schema, or of the object schemas that an intersection
combines. The definitions of such a schema, its `$defs`, join the component schemas under their names, with a number
added to a name that another schema of the document has, and a schema that refers to itself, such as a tree, becomes a
component named after its parameter, such as `TreeController.create.body`.

## OpenAPI options

| Option        | Default                    | Description                                                                                      |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| `document`    | `openapi: '3.1.1'`, `info` | Merged over the generated document with the [merge rules](#merge-rules).                         |
| `schemas`     | none                       | More classes to describe, in `classes`, and the options of the JSON Schema generation.           |
| `operation`   | none                       | A patch applied to every operation, before the `@OpenAPI()` of the controller and of the method. |
| `operationId` | `${Controller}.${method}`  | A function of the route that gives the operationId.                                              |
| `authorized`  | none                       | The security of the actions with `@Authorized()`: requirements, or a function that gives them.   |
| `onSkip`      | none                       | Called with each action that the document leaves out, and the reason.                            |

- The `components.schemas` of `document` replace the generated schemas of the same name.
- `schemas` takes `classes`, `classTransformerMetadataStorage`, `additionalConverters`, `groups`, `always`,
  `strictGroups`, `skipMissingProperties`, `inline` and `schemaNameField`.
- The function of `authorized` receives the roles and the route.

A patch, in `@OpenAPI()` or `operation`, is an object merged into the operation, or a function that receives the
operation and its route, `{ action, path, method }`, and returns the new operation:

<!-- not compiled: a decorator, shown without the class it decorates -->

```typescript
@OpenAPI((operation, route) => ({ ...operation, operationId: `products_${route.method}` }))
```

The patches apply in this order: the `operation` option, then the `@OpenAPI()` of the controller, then that of the
method, each in the order written. The `@ResponseSchema()` entries come before them.

The class-transformer metadata of `@kken94/class-transformer` is used by default, so `@Type()` gives the classes of
nested values and `@Exclude()` and `@Expose()` are followed. With `classTransformer: false` in the server options, it is
not; `schemas.classTransformerMetadataStorage: null` turns it off too.

The schemas describe what the options of the server make of the classes:

|                                                             | Requests                 | Responses                                   |
| ----------------------------------------------------------- | ------------------------ | ------------------------------------------- |
| names, groups, versions and null fields                     | `plainToInstanceOptions` | `instanceToPlainOptions`                    |
| `groups`, `always`, `strictGroups`, `skipMissingProperties` | `validation`             | `responseValidation`, when it holds options |

The four options of the last row, given in `schemas`, take the place of those of the server for both. The options of one
parameter or of one action, such as `transform`, `validate` or `@ResponseClassTransformOptions()`, do not change the
document: a schema describes a class once.

## Merge rules

`@OpenAPI()`, the `operation` option and the `document` option merge their objects into the generated ones:

- objects merge key by key;
- arrays replace, except `parameters`, which merge by `in` and `name`, and the `tags` of the document, which merge by
  `name`;
- a `schema` replaces the generated one instead of merging into it, and a parameter patch with `content` replaces a
  generated `schema`, and the reverse.

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Get('/')
@OpenAPI({ parameters: [{ name: 'page', in: 'query', description: 'From 1', schema: { type: 'integer', minimum: 1 } }] })
list(@QueryParam('page') page?: number) {
  return catalog.list(page ?? 1);
}
```

## Response schemas

`@ResponseSchema(type, options)` takes a class, a built-in type such as `String` or `BigInt`, or the name of a schema
that the `document` option gives. Its options are `statusCode` (the status of the action by default: `@HttpCode()`, else
200), `contentType`, `description` (the reason phrase of the status by default) and `isArray`. Several
`@ResponseSchema()` of one status and media type give a `oneOf`.

An async iterable that goes out as a JSON array is described as any list, with `isArray`. OpenAPI 3.1 has no schema for
the lines of NDJSON nor for server-sent events: give the class of one line, or of the data of one event, as in
`@ResponseSchema(Price)` on an action with `@ContentType('text/event-stream')`.

Every operation describes the error responses of the default error handler, by range, `4XX` and `5XX`: the problem
details of a [JSON action](parameters.md#request-bodies) as `application/problem+json`, with the `ProblemDetails` and
`ValidationError` component schemas, and the text of the others. An operation that describes a range itself, as
`@ResponseSchema(ErrorDto, { statusCode: '4XX' })`, or a `default` response, keeps its own. A schema named
`ProblemDetails` or `ValidationError` in the `document` option, or a class of that name, describes the bodies instead.
The responses of an `errorFormatter` that changes the bodies are described with `@ResponseSchema()`, or for every
operation with the `operation` option; a function given to it or to `@OpenAPI()` can remove them.

A class used both as a request body and as a response gets one schema, unless the two differ: the response schema then
gets the `Output` suffix, as `AccountOutput`, and so do the classes that refer to it. They differ with an `@Exclude()`
or an `@Expose()` for one direction, with a value that the class gives to a property, which a request can leave out,
with a discriminator, whose name every response has, and with [options](#openapi-options) that the server gives to one
direction.

## Converting to OpenAPI 3.0

The document is OpenAPI 3.1. Tools that read only OpenAPI 3.0 need a conversion. @apiture/openapi-down-convert does most
of it, after a script that rewrites what the converter leaves as it is, or stops at:

```bash
node prepare-openapi-3.0.mjs openapi.json openapi-prepared.json
npx --package=@apiture/openapi-down-convert@0.14.2 -- openapi-down-convert --input openapi-prepared.json --output openapi-3.0.json
```

The script rewrites these constructs of OpenAPI 3.1, which the default converters of
`@kken94/class-validator/json-schema` write:

| Construct                                             | Written by                                                                                       | In OpenAPI 3.0                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `not: { type: 'null' }`                               | `@IsDefined()`, `@IsNotEmpty()`                                                                  | left out: a schema rejects null unless it is `nullable`                              |
| `'null'` in `type`, and `{ type: 'null' }` in `anyOf` | `@IsOptional()` and `skipMissingProperties`, `@IsEmpty()`, `@IsIn()` and `@Equals()` with `null` | `nullable: true`; a nested class gets `type: 'object'` and its `$ref` in `allOf`     |
| a list of types                                       | `@IsLatitude()`, `@IsLongitude()`, `@IsIn()` with values of several types                        | `anyOf` with one type each                                                           |
| `const`                                               | `@Equals()`, `@NotEquals()`, the names of a discriminator                                        | `enum` with one value: the converter leaves `0`, `false`, `''` and `null` as `const` |
| a number in `exclusiveMinimum` or `exclusiveMaximum`  | `@IsPositive()`, `@IsNegative()`                                                                 | `minimum` or `maximum`, with `exclusiveMinimum: true` or `exclusiveMaximum: true`    |
| `contentEncoding`                                     | `@IsBase64()`, `@IsBase32()`                                                                     | `format: byte` for base64; left out for the others, at which the converter stops     |
| `contains`                                            | `@ArrayContains()`                                                                               | left out: OpenAPI 3.0 cannot say that a list holds a value                           |
| `prefixItems` with `items: false`                     | `@IsTuple()`                                                                                     | `items` with an `anyOf` of the positions, and `maxItems`: their order is lost        |

The converter then turns `examples` into `example`, and leaves out `contentMediaType`, which `@IsJSON()` and the files
of an upload write (a file keeps its `format: binary`), and `$comment`, `patternProperties`, `propertyNames` and
`unevaluatedProperties`. It takes a property named after one of these keywords, or named `const`, `$id` or `$schema`,
for the keyword, and leaves it out of the schema of its class.

```js
// prepare-openapi-3.0.mjs: node prepare-openapi-3.0.mjs openapi.json openapi-prepared.json
import { readFileSync, writeFileSync } from 'node:fs';

// The values that are data, not schemas.
const DATA = new Set(['example', 'examples', 'default', 'const', 'enum']);
// The objects whose keys are names, such as those of the properties of a schema, not keywords.
const NAMES = new Set([
  ...['properties', 'patternProperties', 'dependentSchemas', '$defs', 'schemas', 'paths', 'webhooks', 'pathItems'],
  ...['responses', 'parameters', 'requestBodies', 'headers', 'content', 'encoding', 'links', 'callbacks'],
  ...['securitySchemes', 'scopes', 'variables', 'mapping'],
]);
const isNullType = schema =>
  typeof schema === 'object' && schema !== null && Object.keys(schema).length === 1 && schema.type === 'null';

function prepare(value, names = false) {
  if (Array.isArray(value)) return value.map(item => prepare(item));
  if (typeof value !== 'object' || value === null) return value;
  if (names) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, prepare(item)]));
  const schema = { ...value };
  // A schema rejects null unless it is nullable.
  if (isNullType(schema.not)) delete schema.not;
  if (Array.isArray(schema.anyOf) && schema.anyOf.some(isNullType)) {
    const members = schema.anyOf.filter(member => !isNullType(member));
    delete schema.anyOf;
    // nullable needs a type beside it, and the schema of a class is an object.
    if (members.length > 1) schema.anyOf = members;
    else Object.assign(schema, members[0].$ref === undefined ? members[0] : { type: 'object', allOf: members });
    schema.nullable = true;
  }
  // A tuple becomes a list of its length, whose items match any of its positions.
  if (Array.isArray(schema.prefixItems) && schema.items === false) {
    schema.items = { anyOf: schema.prefixItems };
    schema.maxItems = schema.prefixItems.length;
    delete schema.prefixItems;
  }
  for (const [key, item] of Object.entries(schema)) {
    if (!DATA.has(key) && !key.startsWith('x-')) schema[key] = prepare(item, NAMES.has(key));
  }
  if ('const' in schema) {
    schema.enum = [schema.const];
    delete schema.const;
  }
  // One type per schema, and nullable for null.
  if (Array.isArray(schema.type) || schema.type === 'null') {
    const types = [schema.type].flat();
    const others = types.filter(type => type !== 'null');
    if (others.length < types.length) schema.nullable = true;
    delete schema.type;
    const anyOf = others.map(type => ({ type }));
    if (others.length === 1) schema.type = others[0];
    else if (others.length > 1 && schema.anyOf === undefined) schema.anyOf = anyOf;
    else if (others.length > 1) schema.allOf = [...(schema.allOf ?? []), { anyOf }];
  }
  // Booleans that make minimum and maximum exclusive.
  if (typeof schema.exclusiveMinimum === 'number') {
    if (schema.minimum > schema.exclusiveMinimum) delete schema.exclusiveMinimum;
    else Object.assign(schema, { minimum: schema.exclusiveMinimum, exclusiveMinimum: true });
  }
  if (typeof schema.exclusiveMaximum === 'number') {
    if (schema.maximum < schema.exclusiveMaximum) delete schema.exclusiveMaximum;
    else Object.assign(schema, { maximum: schema.exclusiveMaximum, exclusiveMaximum: true });
  }
  if (schema.contentEncoding === 'base64') schema.format ??= 'byte';
  delete schema.contentEncoding;
  delete schema.contains;
  return schema;
}

const [input, output] = process.argv.slice(2);
writeFileSync(output, JSON.stringify(prepare(JSON.parse(readFileSync(input, 'utf8'))), null, 2) + '\n');
```

Tools that need Swagger 2.0 take it from the 3.0 document, through a converter from 3.0 to 2.0.

## Importing into Amazon API Gateway

The REST API import of Amazon API Gateway reads OpenAPI 3.0, but
[not all of it](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-known-issues.html): for
example, it does not support `nullable`, which the conversion above writes for every `@IsOptional()`. One more script
leaves out of the 3.0 document what the import does not support:

```bash
node prepare-api-gateway.mjs openapi-3.0.json openapi-gateway.json
```

The result says less than the document, and never something else: what the server accepts still matches its schemas.

| In the 3.0 document                                                            | For API Gateway                                                                                                                                 |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `nullable: true`                                                               | the schema loses its `type`, `enum`, `allOf`, `anyOf`, `oneOf` and `not`, which would refuse null                                               |
| `exclusiveMinimum: true`                                                       | left out: `minimum` then accepts the limit too                                                                                                  |
| `allOf`, `anyOf`, `oneOf` or `not` with a `$ref`                               | left out, and so are a `oneOf` and a `not` whose schemas lose something: they would refuse more                                                 |
| `default`, `deprecated`, `discriminator`, `example`, `examples` and `readOnly` | left out                                                                                                                                        |
| the formats `int32`, `int64` and `decimal`                                     | left out                                                                                                                                        |
| the responses `4XX`, `5XX` and `default`                                       | left out: the response of a method has [a status of three digits](https://docs.aws.amazon.com/apigateway/latest/api/API_PutMethodResponse.html) |
| the schema of a response that is not an object, an array or a `$ref`           | left out                                                                                                                                        |

```js
// prepare-api-gateway.mjs: node prepare-api-gateway.mjs openapi-3.0.json openapi-gateway.json
import { readFileSync, writeFileSync } from 'node:fs';

// What the import does not support.
const KEYWORDS = 'default deprecated discriminator example examples exclusiveMinimum nullable readOnly'.split(' ');
const FORMATS = ['int32', 'int64', 'decimal'];
const COMPOSITIONS = ['allOf', 'anyOf', 'oneOf', 'not'];
// The parts that hold no schema, and the objects whose keys are names, not keywords.
const DATA = ['enum', 'security', 'servers'];
const NAMES = [
  ...['properties', 'schemas', 'paths', 'responses', 'parameters', 'requestBodies', 'headers', 'content', 'encoding'],
  ...['links', 'callbacks', 'securitySchemes', 'scopes'],
];

function relax(value, names = false) {
  if (Array.isArray(value)) return value.map(item => relax(item));
  if (typeof value !== 'object' || value === null) return value;
  if (names) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, relax(item)]));
  const relaxed = {};
  for (const [key, item] of Object.entries(value)) {
    if (DATA.includes(key) || key.startsWith('x-')) relaxed[key] = item;
    else if (!KEYWORDS.includes(key)) relaxed[key] = relax(item, NAMES.includes(key));
  }
  if (FORMATS.includes(relaxed.format)) delete relaxed.format;
  for (const key of COMPOSITIONS.filter(key => key in relaxed)) {
    const text = JSON.stringify(relaxed[key]);
    // With schemas that accept more, oneOf and not would refuse more.
    const isStricter = (key === 'oneOf' || key === 'not') && text !== JSON.stringify(value[key]);
    if (isStricter || text.includes('"$ref":')) delete relaxed[key];
  }
  // Without nullable, each of these would refuse null.
  if (value.nullable === true) for (const key of ['type', 'enum', ...COMPOSITIONS]) delete relaxed[key];
  return relaxed;
}

const [input, output] = process.argv.slice(2);
const document = relax(JSON.parse(readFileSync(input, 'utf8')));
for (const { responses = {} } of Object.values(document.paths).flatMap(path => Object.values(path))) {
  for (const [status, { content = {} }] of Object.entries(responses)) {
    if (!/^\d{3}$/.test(status)) delete responses[status];
    for (const media of Object.values(content)) {
      const { $ref, type } = media.schema ?? {};
      if ($ref === undefined && type !== 'object' && type !== 'array') delete media.schema;
    }
  }
}
writeFileSync(output, JSON.stringify(document, null, 2) + '\n');
```

The script follows that page of the AWS documentation; the tests of this library do not run an import. The page also has
rules that only the application can follow: security schemes of type `apiKey` only, names of schemas with only letters
and digits, and path parameters that fill their whole segment.

## OpenAPI limits

- Interfaces, `any` and `unknown` describe nothing: give such parameters a `type`, and such responses a
  `@ResponseSchema()`.
- Regular expression routes, `@All()` and methods outside the eight of OpenAPI are left out, and reported to `onSkip`.
- A wildcard such as `*path` is one parameter, though it matches several segments. Optional parts give one path for each
  combination, where every parameter is required.
- Express and @koa/router match paths in any case by default, while OpenAPI paths are case-sensitive: two actions on
  `/Users` and `/users` are two paths in the document, though one of them never answers.
- A `@Body()` of a `@Controller()` is described as `application/json`, though Express parses it as text. Describe it
  with `@OpenAPI({ requestBody })`.
- An action that reads the body only with `@RawBody()` is described with a body of any media type, `*/*`. Give its
  format with a function, `@OpenAPI(operation => ({ ...operation, requestBody }))`: an object would add its media types
  to that one.
- A class of `@QueryParams()` whose discriminator [chooses among other classes](validation.md#one-of-several-classes)
  gives no parameter, since OpenAPI has no form for it: describe them with `@OpenAPI({ parameters })`.
- A property with the class of another library, such as an `ObjectId`, has an empty schema: its JSON is known to that
  library alone. Say it with [`@JSONSchema()`](validation.md#values-of-other-libraries).
- A path ends with a slash when the route that the server registers does: `/users/` for `@Get('/')` under a base route,
  or for `@Get()` under one that ends with a slash.
- The document describes the requests that a default router answers. Two actions on `/users` and `/users/` are refused,
  since that router gives the requests of both to the first one, though a [strict router](controllers.md#strict-routers)
  tells them apart. A route whose parts are all optional, such as `@Get('{/:id}')` without a base route or a prefix, has
  the path `/`, which a strict router does not answer.
- Summaries and tags split names into words by case: `getHTTPResponse` becomes `Get http response`.
