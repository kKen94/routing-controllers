# Validation and transformation

How the classes of the parameters are validated and what a client reads when they fail, how to use zod and the like in
their place, and how class-transformer changes what comes in and what goes out. The rules are in the
[guides of class-validator](https://github.com/kKen94/class-validator#guides), and the check of the results in
[Responses](responses.md#validating-responses).

Validation is on by default. A class-typed parameter is built with class-transformer and validated with class-validator
before the action runs, so the action receives a valid instance:

```typescript
import { Type } from '@kken94/class-transformer';
import { IsEmail, IsString, Length, ValidateNested } from '@kken94/class-validator';

class Address {
  @IsString()
  street!: string;

  @IsString()
  city!: string;
}

export class NewCustomer {
  @Length(1, 100)
  name!: string;

  @IsEmail()
  email!: string;

  @ValidateNested()
  @Type(() => Address)
  address!: Address;
}
```

The classes that `PartialType`, `PickType`, `OmitType` and `IntersectionType` of
[`@kken94/class-validator/mapped-types`](https://github.com/kKen94/class-validator/blob/main/docs/mapped-types.md) make
work as parameter types too, with the rules, the class-transformer decorators and the declared types of the properties
they take:

```typescript
import { OmitType, PartialType } from '@kken94/class-validator/mapped-types';

export class CustomerUpdate extends PartialType(NewCustomer) {}
export class CustomerSummary extends OmitType(NewCustomer, ['address']) {}
```

The rules can read the request, such as its user or its language, as the `context` of their arguments: see
[Reading the request in a transform or a rule](#reading-the-request-in-a-transform-or-a-rule).

The `validation` option gives the options of class-validator for every parameter, and the `validate` option of a
parameter is merged over them:

```typescript
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [CustomerController],
  validation: { whitelist: true, forbidNonWhitelisted: true },
});
```

`whitelist` strips the properties that have no rule. `forbidNonWhitelisted` rejects them, and the keys that
class-transformer takes from no request: those of an excluded property and of a getter, and `firstName` where the client
must write `first_name`. `validate: false` on a parameter, or `validation: false` on the server, turns validation off;
`validate: true`, or options, on a parameter turn it on for that parameter even then. The whitelist strips the instance
that class-transformer builds from the request, never an object of your application: a value that already is an instance
of the class of the parameter, such as a user in the session or the state, is validated without `whitelist` and
`forbidNonWhitelisted`, and left as it is.

## One of several classes

A parameter that takes one of several classes is declared with the class that they extend, abstract or not, whose
`@Discriminator()` of
[class-transformer](https://github.com/kKen94/class-transformer/blob/main/docs/nested-objects.md#a-discriminator-on-the-class)
tells them apart:

```typescript
import { Discriminator } from '@kken94/class-transformer';
import { IsPositive } from '@kken94/class-validator';
import { Body, JsonController, Post } from '@kken94/routing-controllers';

@Discriminator({
  property: 'kind',
  subTypes: () => [
    { name: 'circle', value: Circle },
    { name: 'square', value: Square },
  ],
})
export abstract class Shape {}

export class Circle extends Shape {
  @IsPositive()
  radius!: number;
}

export class Square extends Shape {
  @IsPositive()
  side!: number;
}

@JsonController('/shapes')
export class ShapeController {
  @Post('/')
  add(@Body() shape: Shape) {
    return shape instanceof Circle ? Math.PI * shape.radius ** 2 : (shape as Square).side ** 2;
  }
}
```

The body `{ "kind": "circle", "radius": 2 }` gives a `Circle`, with the rules of `Circle`. One whose `kind` is missing,
or names neither class, gets a 400 that lists the names, `kind must be one of the following values: circle, square`. It
is the only error of a body, since class-transformer stops there, however deep the object is; in a list body, every
other item still reports its own. `Shape` itself needs no rules. The [document](openapi.md) describes the body with
`oneOf` and `discriminator`. A body that no property tells apart goes through a [`schema`](#standard-schema).

To accept the other names, give the discriminator a `fallback`: a function that returns the class of such objects, which
needs a rule. No class receives the name, unless `keepDiscriminatorProperty` is `true`:

```typescript
import { Discriminator } from '@kken94/class-transformer';
import { IsPositive, IsString } from '@kken94/class-validator';

@Discriminator({
  property: 'kind',
  subTypes: () => [{ name: 'disc', value: Disc }],
  fallback: () => OtherFigure,
  keepDiscriminatorProperty: true,
})
export abstract class Figure {
  @IsString()
  kind!: string;
}

export class Disc extends Figure {
  @IsPositive()
  radius!: number;
}

export class OtherFigure extends Figure {}
```

The body `{ "kind": "hexagon" }` gives an `OtherFigure` whose `kind` is `hexagon`. Without the option, a class that
declares `kind` with a rule would refuse every object, since the instance has none.

## Validation errors

A value that fails validation gets a 400 `ParamValidationError`, a `BadRequestError`, whose body carries the errors of
class-validator, with the names and the values that the client sent. For example, this class

```typescript
import { Expose, Type } from '@kken94/class-transformer';
import { IsInt, IsString, ValidateNested } from '@kken94/class-validator';

export class OrderLine {
  @Expose({ name: 'product_id' })
  @IsInt()
  productId!: number;
}

export class NewOrder {
  @Expose({ path: ['customer', 'name'] })
  @IsString()
  customerName!: string;

  @ValidateNested({ each: true })
  @Type(() => OrderLine)
  lines!: OrderLine[];
}
```

answers the body `{ "customer": { "name": 5 }, "lines": [{ "product_id": "a" }] }` with:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request body is invalid: customer.name (isString), lines[0].product_id (isInt)",
  "name": "ParamValidationError",
  "errors": [
    {
      "property": "customer",
      "children": [
        {
          "property": "name",
          "value": 5,
          "children": [],
          "constraints": { "isString": "customer.name must be a string" }
        }
      ]
    },
    {
      "property": "lines",
      "value": [{ "product_id": "a" }],
      "children": [
        {
          "property": "0",
          "value": { "product_id": "a" },
          "children": [
            {
              "property": "product_id",
              "value": "a",
              "children": [],
              "constraints": { "isInt": "product_id must be an integer number" }
            }
          ]
        }
      ]
    }
  ]
}
```

- `detail` lists at most ten failed properties, with their rules.
- `errors` holds the `ValidationError` objects, one level for each key and for each position of a list; those of a list
  body start with the positions. The `value` is what the client sent there, before the conversion of class-transformer,
  or the value of the class where the client sent none; in a query and the like, the converted one. A `bigint` is the
  text of its digits, while the error that an `errorFormatter` receives keeps the `bigint`. When one is nested too deep
  to be written as JSON, the errors go out without their values. `validation: { validationError: { value: false } }`
  leaves the values out, and `{ target: true }` adds the validated objects as `target`.
- The errors of the headers, the cookies, the session and the state leave out the values, and the targets that hold
  them, whatever the options of the server: they hold credentials, such as an `Authorization` header or a session
  cookie, and the data of the server. Only the `validate` option of the parameter itself gives them back, with
  `validationError: { value: true }` or `{ target: true }`.
- `paramName` names the parameter, when it has a name.

`validation: { propertyPath: property => [property] }` gives the names of the classes instead, `customerName` here. An
instance that is validated as it is, such as a user in the session, has no other names.

At most 1,000 values are reported, for a list body as for any other, so that a large body does not get a far larger
answer: the `maxErrors` of `validation` changes the limit. A validator that throws, such as a custom rule with a bug,
gives a 500, not a 400.

A value nested more deeply than class-transformer builds or class-validator validates, 64 levels unless their `maxDepth`
option, in `plainToInstanceOptions`, `validation` or the options of the parameter, says otherwise, gets a 400
`ParamDepthExceededError`, whose `detail` names the limit: such a value is made to exhaust the stack of the server, and
is no data that an action expects. A result of an action that is nested that deep, such as one that refers to itself, is
a fault of the server: a 500.

## Refusing a value in a transform

A `@Transform()` that cannot make its value throws a `TransformationError`, and says what the value must be:

```typescript
import { Transform, TransformationError } from '@kken94/class-transformer';
import { IsInstance } from '@kken94/class-validator';

export class Preferences {
  @Transform(
    ({ value }) => {
      try {
        return new Intl.Locale(value as string);
      } catch (cause) {
        throw new TransformationError('must be a language tag, such as it-IT', { cause });
      }
    },
    { toClassOnly: true },
  )
  @IsInstance(Intl.Locale)
  language!: Intl.Locale;
}
```

The client gets a 400 `ParamValidationError`, with the place that the value has in what it sent. The body
`{ "language": "it_IT" }` gives the `detail`
`Request body is invalid: language (language must be a language tag, such as it-IT)`, and an error whose constraint is
`transformation`. For a wrong value inside the one of the property, such as an item of a list, add the keys that lead to
it: `{ path: [1] }`.

It is the only error of a body, or of an item of a list body, since class-transformer stops there: to report every wrong
value at once, return the value as it came, and let `@IsInstance()` refuse it, as in
[Values of other libraries](#values-of-other-libraries).

An `HttpError` that a `@Transform()` throws keeps its status. Any other error is a fault of the server, a 500, and so is
a `TransformationError` that comes from the code of an action.

## What validation never skips

routing-controllers 0.11 turned class-validator's `forbidUnknownValues` off, which let invalid values through
([typestack/routing-controllers#518](https://github.com/typestack/routing-controllers/issues/518)). Here it stays
`true`, its default, so a value that is not an instance of the class is rejected. A value that can never be one, such as
a number or an array where an object is expected, is rejected even with `forbidUnknownValues: false`, and the error says
so: `the value must be an object, not an array`. What would make validation pass anything is a startup error instead,
which names the class and the property that leads to it:

- a validated class without rules, which `forbidUnknownValues` would reject on every request;
- a `@ValidateNested()` property whose class class-transformer cannot know: add `@Type(() => Address)`;
- a validated class parameter with `classTransformer: false`, which would never be built;
- a class that class-transformer refuses for every value, validated or not: a discriminator without classes, or that
  does not name the subclass which the parameter takes, and two properties to which the naming policy gives one name.

The checks go through the nested classes, those of an `@AnyOf()` included. In place of a class with a discriminator they
look at the classes that it names and at its fallback. The function of a `@Type()` that reads the value to choose the
class names none before a request, and is trusted.

**A property that the request cannot fill is not validated.** With `@Exclude({ toClassOnly: true })`, or an `@Expose()`
for a group that the parameter does not have, class-transformer never takes the property from the request, so that its
value, if any, is the one that the class gives. A rule about it would refuse every request, for something that no client
can send. One class can therefore serve a request and its response:

```typescript
import { Exclude } from '@kken94/class-transformer';
import { IsInt, IsString } from '@kken94/class-validator';

export class Article {
  // Of the server alone: not read from a request, and required in a response.
  @Exclude({ toClassOnly: true })
  @IsInt()
  id!: number;

  @IsString()
  title!: string;
}
```

`validation: { properties: () => true }` runs the rules of every property, those included. A rule about the whole
object, of [`@ValidateObject()`](https://github.com/kKen94/class-validator/blob/main/docs/conditions.md#object-rules),
does not run when one of the `properties` that it lists is not validated; one that lists none always runs, and reads
`undefined` for what the request could not fill: list them.

Arrays of classes are validated item by item, and actions with `transformRequest: false` still validate their
parameters: they receive the plain value. That value is the request's own, which `whitelist` cannot strip, so
`whitelist` without `forbidNonWhitelisted` on such an action is a startup error too: the properties without rules would
reach it.

The other way round, `forbidNonWhitelisted` on a class of `@HeaderParams()`, `@CookieParams()` or a validated
`@Session()` is a startup error: every request has headers that the class does not declare, such as `Host` and
`User-Agent`, the browser sends the cookies of the other applications of the domain, and the session middleware gives
every session fields of its own, such as `cookie` with express-session and `isNew` with koa-session, so that each
request would get a 400. Set `validate: { forbidNonWhitelisted: false }` on such a parameter: the whitelist then strips
them.

## Standard Schema

A parameter can be validated by any [Standard Schema](https://standardschema.dev) validator, such as those of zod,
valibot or ArkType, instead of a class:

```typescript
import { Body, JsonController, Post } from '@kken94/routing-controllers';
import { z } from 'zod';

const NewUser = z.object({ email: z.email(), age: z.coerce.number().int().min(18) });

@JsonController('/users')
export class UserController {
  @Post()
  create(@Body({ schema: NewUser }) user: z.infer<typeof NewUser>) {
    return user;
  }
}
```

The schema receives the value as the request has it: strings for route parameters, query parameters, headers and cookies
(`parse: true` parses JSON first), the parsed body for `@Body()`, the values of the session and the state as they are.
Its output is what the action receives. It takes the place of the conversions of this library, of class-transformer and
of class-validator for that parameter, so `type`, `isArray`, `transform` and `validate` cannot be given with it: the
server does not start. It runs on a missing value too, so that its defaults apply; `required: true` still answers a
missing value with a 400 first.

A rejected value is a 400 `ParamSchemaError`, whose `detail` lists the paths of the issues, at most ten, and whose
`errors` lists the issues, each with its `path` and its `message`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request body is invalid: age",
  "name": "ParamSchemaError",
  "errors": [{ "path": ["age"], "message": "Too small: expected number to be >=18" }]
}
```

The `errors` stop after 1,000 issues, and before the JSON of their paths and messages passes 100,000 characters; the
first issue is always there, and no text is cut. Each path repeats the keys above it, so that one long key over many
wrong items would otherwise make an answer a thousand times larger than the request. The `detail` counts every issue,
and the `issues` of the error hold them all, for the logs.

For the headers, the cookies, the session and the state the messages are `'is invalid'`, since the message of a library
may quote the value; the `issues` of the error keep them. A validator that throws gives a 500. The OpenAPI document
describes the parameter with the JSON Schema of the validator when its library provides one, as zod does through
Standard JSON Schema, and leaves it open otherwise.

## Transforming parameters and results

class-transformer builds the class instances of the parameters with `plainToInstance`, and turns results into plain
objects with `instanceToPlain`. Its options apply at every level:

| Where                | Parameters                         | Results                                      |
| -------------------- | ---------------------------------- | -------------------------------------------- |
| server               | `plainToInstanceOptions`           | `instanceToPlainOptions`                     |
| controller or action | `{ transformRequest: false }`      | `{ transformResponse: false }`               |
| action               |                                    | `@ResponseClassTransformOptions({ groups })` |
| parameter            | `@Body({ transform: { groups } })` |                                              |

```typescript
import { Exclude, Expose } from '@kken94/class-transformer';
import { Get, JsonController, Param, ResponseClassTransformOptions } from '@kken94/routing-controllers';

export class Account {
  id!: number;
  email!: string;

  @Exclude()
  passwordHash!: string;

  @Expose({ groups: ['admin'] })
  lastLogin!: Date;
}

@JsonController('/accounts')
export class AccountController {
  @Get('/:id')
  @ResponseClassTransformOptions({ groups: ['admin'] })
  getOne(@Param('id') id: number) {
    return accounts.find(id);
  }
}
```

`classTransformer: false` turns class-transformer off: parameters are then plain values, and validated class parameters
stop the server at startup. Each value of an async iterable is transformed on its own, as a result is, and so is the
`data` of a server-sent event. Streams of bytes and typed arrays are never transformed.

It is class-transformer that writes the text of a `bigint`: with `classTransformer: false`, or
`transformResponse: false`, a result that holds one is a 500, since `JSON.stringify()` throws for it. So is a result
that refers to itself. On Koa, which writes the JSON once the action is over, these 500s are those of Koa itself, in
text, which no `errorFormatter` sees. The parameters are still read.

## Names in requests and responses

`@Expose({ name })` and `@Expose({ path })` give a property another name in JSON, or a place inside an object, and the
`namingPolicy` of class-transformer gives one to every property:

```typescript
import { snakeCaseNaming } from '@kken94/class-transformer';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [CustomerController],
  // The property firstName of a class is first_name in the requests, and in the responses.
  plainToInstanceOptions: { namingPolicy: snakeCaseNaming },
  instanceToPlainOptions: { namingPolicy: snakeCaseNaming },
});
```

These are the names of the bodies and of the results, and also of the query, the headers, the cookies and the route
parameters that a class takes, of the [errors](#validation-errors) and of the [OpenAPI document](openapi.md). A name for
one direction, as in `@Expose({ name: 'id', toPlainOnly: true })`, holds in the requests or in the responses alone. Only
the properties of classes are named: the keys of a `Map`, of a record or of an object without a class are data, and stay
as they are.

## Reading the request in a transform or a rule

The functions of `@Transform()`, `@Type()` and `@Exclude({ if })`, and the rules of class-validator with their messages
and their conditions, receive the [action of the request](extending.md#the-action-of-a-request) as their `context`: the
same object that the interceptors and the checkers receive.

```typescript
import type { Request } from 'express';
import { Transform } from '@kken94/class-transformer';
import {
  IsInt,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from '@kken94/class-validator';
import type { Action } from '@kken94/routing-controllers';

@ValidatorConstraint({ name: 'isOwnTenant' })
class IsOwnTenant implements ValidatorConstraintInterface {
  validate(tenant: unknown, { context }: ValidationArguments<object, Action<Request> | undefined>): boolean {
    return tenant === context?.request.get('x-tenant');
  }
}

export class Product {
  @IsInt()
  id!: number;

  @Validate(IsOwnTenant)
  tenant!: string;

  // { en: 'Desk', it: 'Scrivania' } in the database, and the name in the language of the client in the response.
  @Transform<Record<string, string>, Product, Action<Request> | undefined>(
    ({ value, context }) => value[context?.request.acceptsLanguages('en', 'it') || 'en'],
    { toPlainOnly: true },
  )
  name!: Record<string, string>;
}
```

On Koa, `context.context` is the context of Koa, with its state and its session: type it as
`Action<Request, Response, Context> | undefined`, with the types of Koa. The `| undefined` is for the same class outside
a request, in a job or a test, where there is no action: TypeScript takes the type as you state it, and cannot ask for
it.

The context reaches every parameter with a class, each result, each value of an async iterable and the `data` of each
event, and the [validation of the responses](responses.md#validating-responses). A `context` of your own, in any of the
options of class-transformer and class-validator above, takes its place, and `context: undefined` gives none. It is
never in an error, nor in a response. A [Standard Schema](#standard-schema) receives none, since its interface has no
place for it.

## Values of other libraries

A result that holds an `ObjectId`, a decimal or a date of another library goes out as `JSON.stringify()` writes it, with
the `toJSON()` of its class, and needs no decorator. A request gives such a value as text, in a body as in the class of
a query, of headers, of cookies or of route parameters. A `@Transform()` that makes it only from text that is right,
with `@IsInstance()`, answers anything else with a 400:

```typescript
import { Transform } from '@kken94/class-transformer';
import { IsInstance } from '@kken94/class-validator';
import { JSONSchema } from '@kken94/class-validator/json-schema';
import { ObjectId } from 'bson';

export class PostUpdate {
  // The document cannot know the JSON of an ObjectId.
  @JSONSchema(() => ({ type: 'string', pattern: '^[0-9a-f]{24}$' }))
  @IsInstance(ObjectId)
  @Transform(({ value }) => (typeof value === 'string' && ObjectId.isValid(value) ? new ObjectId(value) : value), {
    toClassOnly: true,
  })
  author!: ObjectId;
}
```

`@Type(() => ObjectId)` is not for a request: of an object such as `{}` it would make a new, random id, which the
validation accepts. class-transformer says more on the
[values of other libraries](https://github.com/kKen94/class-transformer/blob/main/docs/values.md#values-of-other-libraries).
