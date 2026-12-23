# Changelog

The notable changes of each release, in the format of [Keep a Changelog][keep-a-changelog]. The versions follow
[Semantic Versioning][semver], and these changes are breaking, so they come only in a major version:

- removing or renaming an export, a decorator or an option, or changing what one of them does as documented;
- changing the public types so that code that compiled before, with a supported version of TypeScript and the same
  settings, fails to compile;
- raising a floor: the oldest supported version of Node.js or of TypeScript, in the Requirements of the README, or of a
  peer dependency, in package.json. A peer floor that moves to the release that fixes a security advisory is the
  exception: it comes in a minor version, and its entry under Security says so.

A fix that makes the library do what its documentation says comes in a patch version, even when code relied on the bug,
and its entry under Fixed says so.

## [Unreleased]

This version works with version 2 of `@kken94/class-transformer` and `@kken94/class-validator`: requests, responses,
errors and the OpenAPI document all have the names, the groups and the values that these two give. An action can return
an async iterable, sent as JSON, NDJSON or server-sent events, and read the raw body of its request; controllers can
share a prefix, and all the interceptors of an action have one order. The [migration guide][migration-guide] has the
steps, from 1.x and from routing-controllers 0.11.

### Breaking Changes

- The peer dependencies are `@kken94/class-transformer` ^2.0.0 and `@kken94/class-validator` ^2.0.0. Upgrade the three
  packages in one command, or npm stops with `ERESOLVE`. The classes of your requests and responses follow what changes
  in the other two, in the changelogs of [class-transformer][class-transformer-changelog] and of
  [class-validator][class-validator-changelog]: for example, a missing object with `@ValidateNested()` is a 400.
- The 400 of a validation has the names and the values that the client sent
  ([typestack/class-transformer#1705](https://github.com/typestack/class-transformer/issues/1705),
  [typestack/class-validator#220](https://github.com/typestack/class-validator/issues/220),
  [typestack/class-validator#1273](https://github.com/typestack/class-validator/issues/1273)). For
  `@Expose({ name: 'first_name' }) firstName`, its `detail`, its `errors` and their messages say `first_name`, with the
  value of the body, where they said `firstName`, with the value that class-transformer had made of it. A
  `ResponseValidationError` has the names that go out in the same way.
  `validation: { propertyPath: property => [property] }` gives the names of the classes again.
- Each wrong item of a list has an error of its own, in the `children` of the error of the list, and the `detail` names
  it, as `tags[1] (isString)`. The failures of all the items were together in the `constraints` of the list.
- A 400 reports at most 1,000 wrong values, for a list body as for any other: the `maxErrors` of `validation` changes
  the limit. The `errors` of a `ParamSchemaError` hold at most 1,000 issues, and 100,000 characters of paths and
  messages, since the path of each issue repeats the keys above it: a body of 100 kB could ask for an answer of 100 MB.
  Its `issues` still hold them all.
- The rules of a property that a request cannot fill do not run on it: one with `@Exclude({ toClassOnly: true })`, or
  with an `@Expose()` for a group that the parameter does not have. They answered every request with a 400.
  `validation: { properties: () => true }` runs them.
- An object whose discriminator has an unknown name, or none, is a 400 that lists the names
  ([typestack/class-transformer#1762](https://github.com/typestack/class-transformer/issues/1762),
  [typestack/class-validator#2199](https://github.com/typestack/class-validator/issues/2199),
  [typestack/class-validator#1033](https://github.com/typestack/class-validator/issues/1033)). It became an instance of
  the base class, and only the rules of that class ran. Name a `fallback` class in the discriminator to accept such an
  object.
- A single value for a property that holds a list is a list of one in a form, urlencoded or multipart, where it was a
  string that the rules with `each` did not look at. In a query, the headers, the cookies and the route parameters,
  where an array already took one, so do a `Set`, a property with another name in the request, and one that only its
  rules make a list. In a JSON body, which has lists, a string in the place of a list fails its rules.
- `controllers`, `middlewares` and `interceptors` take only classes with the decorator of their list. Any other, such as
  a service or a base class, stops the server with a `TypeError` that names every such class of the list. It was
  ignored, and its routes were missing without a sign.
- A middleware class without a `use()` or `error()` method, or without `use()` on Koa, and an interceptor class without
  `intercept()`, stop the server at startup. A global middleware whose `use` is a field that holds a function, such as
  an authentication guard, never ran, without a sign; the others answered every request with a 500. Write a method.
- `@UseBefore()`, `@UseAfter()` and `@UseInterceptor()` throw a `TypeError` for a value that is neither a class nor a
  function, which answered every request with a 500.
- A class of a parameter that class-transformer refuses for every value stops the server at startup, with an error that
  names the class and the property, and so does one of `@ResponseSchema()` with `responseValidation`: a discriminator
  without classes, or two properties to which the naming policy gives one name. The first chose no class, and the second
  answered each request with a 500.
- The schemas of the OpenAPI document follow the defaults of the classes: a property with an initializer that passes its
  rules, such as `quantity = 1`, has a `default` in a request, and is no longer `required` there. A class that serves a
  request and a response then has two schemas, `Item` and `ItemOutput`: a client generated from the document finds the
  type of its responses under the second name.
- `BaseDriver.checkResponse()` takes the `Action` of the request as a third argument, which the rules receive as their
  context: a driver of your own that calls it, or overrides it, passes it on.
- The metadata of the decorators is on `globalThis` under
  `Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2')`, since its shape is another. A server of 2.x
  refuses, by its name, a controller that 1.x decorated. The container of `useContainer()` and the identity of the error
  classes keep their keys, so that both versions share them.
- All the interceptors of an action run in one order, by descending priority: the global ones, those of the controller
  and those of the action, in this order for equal priorities. A global interceptor with a negative priority, which ran
  before those of the controllers and of the actions, runs after them, and a class with `@Interceptor({ priority })`
  keeps its priority when `@UseInterceptor()` attaches it. `InterceptorMetadata.priority` is always a number.
- `@Interceptor()` throws a `TypeError` for a priority that is no finite number, such as `NaN`, which left the
  interceptors in no certain order.
- An action of a `@JsonController()` is a JSON action whatever its `@ContentType()`, such as `text/csv`: it answers its
  errors as problem details, which were text, it refuses a body that is not JSON with a 415, and its OpenAPI operation
  describes these errors. For errors in text, move the action to a `@Controller()`, or shape them with `errorFormatter`.
- Express: the `@UseAfter()` and the global `after` middlewares run after an action that returns binary data, and after
  a stream once it was sent whole, as they do after any other result.
- `@Body({ required: true })` asks that the request carries a body, and an empty object or list is one: `{}` gets the
  validation errors of the fields that it lacks, or reaches an action without a class. Both got the
  `Request body is required.` of a missing body. A driver of your own returns `undefined` from `getParamFromRequest()`
  for a missing body, since the `{}` of a request that had none would count as sent.
- An action whose body a middleware read before it and left nowhere answers a 500, whose error names the decorator and
  the fix: register that middleware after the routes, or for other paths. `@Body()` gave `{}`, as if the client had sent
  no body.
- A result that is an async iterable, such as that of an `async *` method, goes out value by value (see Added). It was
  sent as `{}`, or as its own fields when it had some: an object that is also an async iterable, such as a page of an
  API client, now sends the values of its iterator, which may fetch every page. Return `page.data` or `{ ...page }` to
  send that page.
- `@Header('Content-Type', ...)`, with its name in any letter case, means the same as `@ContentType()`: the result goes
  out as JSON when the type is a JSON one, and as it is otherwise, and the OpenAPI document has that type. With
  `text/csv`, a JSON action sent a string in quotes, and with `application/json`, an action of a `@Controller()` sent
  one that was no JSON. NDJSON, JSON Lines and `application/json-seq` are no JSON types: a string goes out as it is,
  where it was one JSON string, and an action of a `@Controller()` with such a type answers its errors in text. The new
  `ActionMetadata.contentType` holds the type, whichever decorator gives it.

### Added

- The functions of `@Transform()`, `@Type()` and `@Exclude({ if })`, and the rules of class-validator with their
  messages and their conditions, receive the `Action` of the request as their `context`, for the parameters, for the
  results and in `responseValidation`
  ([typestack/class-transformer#900](https://github.com/typestack/class-transformer/issues/900),
  [typestack/class-validator#677](https://github.com/typestack/class-validator/issues/677)): a rule can check the tenant
  of the user, and a transform write a text in the language of the client. A `context` of your own in the options of
  class-transformer or class-validator takes its place.
- A class of `@QueryParams()` reads the parts of a key: with `@Expose({ path: ['page', 'size'] }) size: number`,
  `?page[size]=20` gives the number 20, on both drivers and with any query parser. The OpenAPI document describes these
  properties as one parameter, `page`, with the style `deepObject`.
- A parameter takes one of several classes when it is declared with the class that they extend, abstract or not, and
  that class has a `@Discriminator()` of class-transformer. The document describes such a class with `oneOf` and
  `discriminator`. The startup checks look at the classes that a discriminator names, and at those of an `@AnyOf()`.
- `ParamMetadata.showsValue` tells whether the errors of a parameter may show its value, for a driver of your own that
  builds them.
- The `ValidationError` schema of the document has the `constraintValues` that
  `validation: { validationError: { constraintValues: true } }` adds to the errors.
- The script of the README that prepares the document for a conversion to OpenAPI 3.0 takes the tuples of `@IsTuple()`
  too.
- `@RoutePrefix('/admin')` puts a path in front of the base route of a controller, or of every controller that extends
  the decorated class: a group of controllers has its prefix written once, next to the `@Authorized()` and the
  middlewares that it shares
  ([typestack/routing-controllers#531](https://github.com/typestack/routing-controllers/issues/531)). The prefixes of a
  class and of its ancestors add up, after the `routePrefix` of the server. `getMetadataArgsStorage().routePrefixes`
  holds them, as `RoutePrefixMetadataArgs`.
- `@UseInterceptor(FlushInterceptor, { priority: 10 })`, with the `UseInterceptorOptions` type, gives the interceptors
  that it lists a priority among all those of an action, the global ones included
  ([typestack/routing-controllers#860](https://github.com/typestack/routing-controllers/issues/860)).
- `getResponseBody(response)`, from `@kken94/routing-controllers/express`, gives an `after` middleware, or a listener on
  the `finish` of the response, the body that was sent before it became text, that of an error included
  ([typestack/routing-controllers#1479](https://github.com/typestack/routing-controllers/issues/1479)).
- `createParamDecorator({ body: true, value: (action, body) => ... })` gives the function of the decorator the parsed
  body, on an action without `@Body()` too, where `action.request.body` was undefined
  ([typestack/routing-controllers#133](https://github.com/typestack/routing-controllers/issues/133)). The new
  `ParamMetadata.readsBody` tells the parameters whose value comes from the parsed body.
- `@RawBody()`, with the `RawBodyOptions` type, gives an action the bytes of the request body, whatever its media type,
  alone or next to `@Body()`: for the signature of a webhook, or a format that no parser reads
  ([typestack/routing-controllers#1554](https://github.com/typestack/routing-controllers/issues/1554)). They are also on
  the request of Node.js as `rawBody`, for the authorization checker and the middlewares of the action. A driver of your
  own gives them for the new parameter type `raw-body`, or refuses it in `findParamProblem()`:
  `ActionMetadata.isBodyUsed` counts these actions too, and the new `isBodyParsed` and `isRawBodyUsed` tell what they
  read.
- An action can return an async iterable, such as an `async *` method or the cursor of a database, or a stream of
  objects, of Node.js or of the web: its values go out one at a time, as the client reads them. The media type of the
  response gives their format: a JSON array, the lines of NDJSON, or strings and bytes as they are. Each value goes
  through class-transformer and, in a JSON array, through the `responseValidation` option. An error before the first
  value is answered as any error of the action, and the iterable is closed when the client leaves. A driver of your own
  opens such a result with `BaseDriver.openValues()`, and `jsonText()` gives the JSON of each value.
- Server-sent events: with `@ContentType('text/event-stream')`, each value of an async iterable is an event, a string or
  an object with the fields of the new `ServerSentEvent` type
  ([typestack/routing-controllers#848](https://github.com/typestack/routing-controllers/issues/848)). A value that the
  client would drop in silence, and a name or an id that would write another event, are errors, and so is a result that
  holds no events, such as a list or an RxJS Observable.
- A parameter declared as a `bigint`, or with `type: BigInt`, alone or in a list, and a `bigint` property of a class of
  `@QueryParams()` and the like, are read from decimal digits with an optional sign, and any other text is a 400. The
  parameter received the string, and the property a number that had lost digits. The OpenAPI document describes them,
  and `@ResponseSchema(BigInt)`, as a string of digits. In a body, use `@Type(() => BigInt)` with `@IsBigInt()`.
- A class with a private or protected constructor, such as one that makes its instances in a static method, is accepted
  wherever a class is named: in the `type` of a parameter, in `@ResponseSchema()`, in the options of the server, and by
  the decorators of classes. `AnyClass` includes them. `AbstractClass` and `ClosedClass` are its two halves.

### Fixed

- `responseValidation` no longer answers a right result with a 500 when a property of its class has a name, an
  `@Exclude()` or a group for the responses alone: the class reads the names that went out, and what did not go out is
  not validated.
- `responseValidation` no longer reads the defaults of the classes: a result without a required property that has a
  default gives the error that the OpenAPI document implies, and one without an optional property goes out whatever its
  default. The first went out, and the second was a 500.
- The strings of a query, a header, a cookie or a route parameter are converted for the properties that have another
  name there too: `?page_size=20` gives the number 20 to `@Expose({ name: 'page_size' }) pageSize: number`, and to
  `pageSize` under the `snakeCaseNaming` policy. They stayed strings, which the rules of a number refused.
- An `ObjectId`, a decimal, or a date of a library such as luxon in a result goes out as its `toJSON()` writes it
  ([values of other libraries](https://github.com/kKen94/class-transformer/blob/main/docs/values.md#values-of-other-libraries)).
  It went out with its internal fields, or as a 500.
- The OpenAPI document follows the options of the server: the naming policies, the groups and the versions of
  `plainToInstanceOptions` and `instanceToPlainOptions`, and the groups of `validation`. It had the properties and the
  rules of every group, and the names without the policy. The `groups`, `always`, `strictGroups` and
  `skipMissingProperties` of the `schemas` option take the place of those of the server.
- A result that is a `bigint`, or holds one, goes out as its decimal text, where it was a 500, and so does a `bigint` in
  the body of an error, such as the value that failed a validation. With `classTransformer: false` such a result is
  still a 500.
- The body that an `errorFormatter` receives for a validation error is JSON whatever the client sent: a `bigint` in it
  is its text, and when a value is nested too deep to be written, the errors have no values. A list nested 8,000 levels
  deep, in the place of an object, turned the 400 into a 500.
- A stream or an async iterable that an action returned is closed when an interceptor fails after it. Each such request
  left a file, or a cursor, open.
- Koa over HTTP/2: a body without a `Content-Length`, which HTTP/2 allows, counts as a body for `required` and for the
  415 of a body that is not JSON. It counted as missing.
- A class of `@QueryParams()` and the like whose properties all have a `@Type()` needs no types recorded by the
  compiler: one compiled with standard decorators stopped the server.
- A result that is an object without a prototype, such as a row of `node:sqlite`, goes through class-transformer, as one
  inside a list did.
- Express: an action of a `@JsonController()` with a `@ContentType()` that is not JSON, such as `text/csv`, reads the
  JSON bodies of its requests. A text parser refused them, and `@Body()` gave `{}`.
- Koa: an action whose body a platform such as Cloud Functions read before it takes the parsed body that the platform
  left on the request of Node.js, `context.req.body`, as on Express, and answers with its own status. It received `{}`,
  and answered with a 499.
- An action that returns a Node.js stream of objects no longer stops the process on Node.js 22, with an uncaught
  `ERR_INVALID_ARG_TYPE`, nor cuts the connection on later versions.
- Express: a `HEAD` request for a stream, and a stream with a status that has no body, such as a 204, are answered at
  once, and the stream is destroyed. They were answered once the stream had been read to its end, and never when it had
  none.
- Express: a stream of another library, such as readable-stream, or of the legacy Stream API goes out whole. A large one
  could leave the request open: it closed, as they do at their end, while its last bytes still waited for the client.
- Express: a stream that closes before its end, without an error, is one that failed: the client gets a 500 before the
  first byte, and a cut response after it. One that destroys itself right after its last chunk goes out whole. Both left
  the request open.
- Express: a stream that the action returns once its client left is destroyed. It stayed open.

## [1.0.1][v1.0.1] - 2026-12-22

### Fixed

- `routingControllersToSpec` throws the `ParamConfigurationError` that stops the server when the type of a parameter, or
  of a property that a class of `@QueryParams()` and the like reads from strings, is unknown: when reflect-metadata is
  not loaded before the controllers, for example. It gave such a parameter an empty schema without a word, so the
  document of a server that does not start looked complete. Load reflect-metadata first, as the README says, or give the
  parameter its `type`.
- The validation error of a value that is no object, where a class is expected, says what is wrong: a list sent as the
  body of an action gets `the value must be an object, not an array`, in the `detail` of the response and in the
  constraint `unknownValue` of its `errors`. The constraint said `an unknown value was passed to the validate function`,
  and `detail` only `unknownValue`. The errors of the `responseValidation` option say it too.
- The README no longer presents the OpenAPI 3.0 document as ready for Amazon API Gateway, whose import does not support
  `nullable`, `exclusiveMinimum` and other keywords that the document has: a second script leaves them out.
- The migration guide starts with the packages to uninstall: npm refuses the new ones next to Express 4 or Koa 2, and
  installs the original ones again for routing-controllers-openapi. It also has the steps that it lacked, for the global
  middlewares of Koa, for required bodies sent empty, and for the values nested too deeply that code of the application
  transforms or validates itself.

## [1.0.0][v1.0.0] - 2026-12-22

First release of the fork, published on npm as `@kken94/routing-controllers`. It brings the library to current
TypeScript, Node.js and frameworks: Express 5 and Koa 3 through their own entry points, ESM and CommonJS builds, and the
`@kken94` forks of class-transformer and class-validator. Error responses no longer reveal what they should not, and a
misconfigured server stops at startup instead of letting requests through unchecked. The OpenAPI generation of
routing-controllers-openapi 5.0.1 is folded in. The [migration guide][migration-guide] lists the steps from 0.11.

### Breaking Changes

#### Package

- Node.js 22.12 or later is required, and TypeScript 5.6 or later for the type declarations. The code targets ES2022.
- The package declares its entry points in `exports`: the root, `@kken94/routing-controllers/express`,
  `@kken94/routing-controllers/koa` and `@kken94/routing-controllers/openapi`, each with an ESM build for `import` and a
  CommonJS build for `require`
  ([typestack/routing-controllers#1506](https://github.com/typestack/routing-controllers/issues/1506)). Deep imports
  into the build folders no longer resolve.
- The root entry loads no framework. `createExpressServer`, `useExpressServer`, `ExpressDriver`,
  `ExpressMiddlewareInterface` and `ExpressErrorMiddlewareInterface` are in `@kken94/routing-controllers/express`;
  `createKoaServer`, `useKoaServer`, `KoaDriver` and `KoaMiddlewareInterface` in `@kken94/routing-controllers/koa`.
- Express 5 replaces Express 4
  ([typestack/routing-controllers#1531](https://github.com/typestack/routing-controllers/issues/1531)). Koa 3 is
  supported with @koa/router 15 or 16, and @koa/bodyparser 6 replaces koa-bodyparser. Routes follow the syntax of
  path-to-regexp 8, which Express 5 and @koa/router share: named wildcards (`/*path`), braces for optional parts
  (`/users{/:id}`), and no patterns inside a route (`/:id(\\d+)`), for which a regular expression route is the
  replacement.
- The frameworks and the modules of each feature are optional peer dependencies, instead of optionalDependencies that
  installed Express and Koa for everyone
  ([typestack/routing-controllers#710](https://github.com/typestack/routing-controllers/issues/710)): express ^5.1.0;
  koa ^3.3.1 with @koa/router ^15.7.2 or ^16.0.0 and @koa/bodyparser ^6.0.0; multer ^2.5.0 or @koa/multer ^4.0.0; cors
  ^2.8.5 or @koa/cors ^5.0.0; express-session ^1.18.2; and @types/express ^5.0.0 and @types/koa ^3.0.0, whose types the
  declarations of the driver entries name, so that npm refuses @types/express 4 (ERESOLVE). The library loads none of
  them by name: the application imports cors and multer and passes them through the options. Each floor is above the
  known security advisories of its package: @koa/router 15.7.2, koa 3.3.1 and multer 2.5.0 are the releases that fix the
  latest ones. CI type-checks and tests the package with these lowest versions, and audits them.
- `@kken94/class-transformer` ^1.1.0 and `@kken94/class-validator` ^1.0.0 replace class-transformer and class-validator,
  as peer dependencies that the application shares with the library. Classes must import their decorators from them: the
  original packages keep their rules in stores of their own, which this package does not read.
- reflect-metadata is an optional peer dependency ^0.2.2 instead of a dependency, and the library never imports it. The
  application imports it before its controllers; when it is missing or late, the server stops at startup.
- glob, template-url and the loading of classes from directories are removed
  ([typestack/routing-controllers#1536](https://github.com/typestack/routing-controllers/issues/1536),
  [typestack/routing-controllers#1428](https://github.com/typestack/routing-controllers/issues/1428)). The only runtime
  dependency is path-to-regexp ^8.4.2, which only the OpenAPI entry loads.
- cookie is removed: the library reads the `Cookie` header itself, by the rules of cookie 2. Since cookie 2 is published
  only as an ES module, a test suite that runs as CommonJS, as ts-jest sets it up by default, would have needed a
  transform to load the driver entries.
- The metadata of the decorators and the container are kept on `globalThis` under
  `Symbol.for('@kken94/routing-controllers.metadata-args-storage.v1')` and
  `Symbol.for('@kken94/routing-controllers.container.v1')`, instead of the `routingControllersMetadataArgsStorage`
  property and a container per copy of the module. They are plain data, which every copy of this major version loaded in
  one process shares, such as the ESM and the CommonJS build or two installs of 1.x, and which each copy reads and
  changes with code of its own; within 1.x their shape only gains fields. A value of another shape under one of these
  keys, such as the data of another major version, makes the library throw a `TypeError` instead of replacing it.
  routing-controllers 0.x, loaded in the same process, keeps its own.

#### Removed APIs

- Glob strings in `controllers`, `middlewares` and `interceptors`: they take lists of classes only. An omitted or empty
  list registers nothing, where 0.x registered every decorated class.
- The options `classToPlainTransformOptions`, `plainToClassTransformOptions` and `errorOverridingMap`. They stop the
  server with a `TypeError` that names the replacement: `instanceToPlainOptions`, `plainToInstanceOptions` and
  `errorFormatter`.
- `cors: true` and `cors: corsOptions`. The option takes the middleware: `cors(corsOptions)` from cors on Express,
  `koaCors(options)` from @koa/cors on Koa.
- `RoleChecker` and `@Authorized(RoleCheckerClass)`, which never ran the checker.
- `IocAdapter`, now `IocContainer`; `getFromContainer`; the `fallback` option of `useContainer`.
- `InvalidParamError`, now `ParamNormalizationError`.
- `ErrorHandlerMetadataArgs`, the `'error-code'` response handler type, `ActionMetadata.appendParams` and
  `ActionMetadata.methodOverride`, and `MiddlewareMetadata.instance`.
- `ActionMetadata.appendBaseRoute`: a driver registers `action.fullRouteWithPrefix(this.routePrefix)`.
- `BaseDriver.processJsonError`, `processTextError` and `merge`, and the driver loaders `ExpressDriver.loadExpress`,
  `loadBodyParser`, `loadMulter` and `KoaDriver.loadKoa`. The drivers take the application and the `cors`, `multer` and
  `bodyParser` options in their constructors: `new ExpressDriver(app?, { cors, multer, bodyParser })` and
  `new KoaDriver(koa?, router?, { cors, multer, bodyParser })`. `createExecutor`, which gave `cors` to the driver in
  0.x, throws a `TypeError` for any of the three that the driver did not get.

#### Changed APIs

- The decorators have precise types (`ClassDecorator`, `MethodDecorator`, `ClassOrMethodDecorator`, `ParamDecorator`)
  instead of `Function`, and check where they are applied: a decorator in the wrong place, or applied as a standard
  decorator without `experimentalDecorators`, throws a `TypeError` that names the place or the setting.
- `@Authorized()` takes a role or a list of roles as strings, and `AuthorizationChecker` receives `string[]`, the roles
  of the class first.
- The `authorizationChecker` allows a request only when it returns `true`, or a promise of `true`: any other value
  denies it. 0.x let every truthy value through, so that a checker that returned the user it found, the string
  `'false'`, `1`, `{}` or `[]` opened the route.
- `IocContainer.get(cls, action?)` may return `undefined` or `null`, and the library then creates the instance itself.
  The container receives the action for every class it creates, middlewares included, on each request.
- The error classes have new constructors:
  - `new AccessDeniedError(message?, options?)` and `new AuthorizationRequiredError(message?, options?)`, instead of the
    action;
  - `new ParamRequiredError(param, options?)`;
  - `new ParamNormalizationError(name, type, options?)`, for `new InvalidParamError(value, name, type)`;
  - `new ParameterParseJsonError(name, options?)`, with the error of `JSON.parse` as its `cause`;
  - every HTTP error takes an optional message, `InternalServerError` included, and `HttpErrorOptions` last: the
    `ErrorOptions` of a `cause`, and the `headers` of its response.
- Error names are on the prototype of each class, so `JSON.stringify(error)` and `Object.keys(error)` no longer include
  them.
- `createExpressServer()` returns Express's `Application` and `createKoaServer()` a `Koa`, instead of `any`
  ([typestack/routing-controllers#1244](https://github.com/typestack/routing-controllers/issues/1244)).
  `useExpressServer()` and `useKoaServer()` return the application they were given.
- `controllers`, `middlewares` and `interceptors` are typed `readonly AnyClass[]`, and so are the class lists of the
  `MetadataArgsStorage` filters.
- `BodyOptions.type` and `ParamOptions.type` are `AnyClass`; `BodyOptions.options` and `UploadOptions.options` are
  `object`; `ActionMetadata.bodyExtraOptions` is an `object`, the options of every `@Body()` and `@BodyParam()` of the
  action, merged in the order of its parameters.
- `CustomParameterDecorator.value` returns `unknown`, and `ParamMetadataArgs.transform` is typed as it is called,
  `(action, value?)`.
- `BaseDriver.app` is `unknown`, `ExpressDriver.app` an `Application` or a `Router` and `KoaDriver.app` a `Koa`. The
  transform options of `BaseDriver` are `instanceToPlainOptions` and `plainToInstanceOptions`, and its error handling is
  in `errorResponse`, `errorBodyFormat`, `isJsonError`, `isNegotiatedError`, `errorResponseHeaders`, `errorHeaders`,
  `jsonErrorBody`, `textErrorBody`, `serverErrorResponse` and `reportLateError`, with the `unansweredErrorFormat` that
  the actions of the server decide. A driver has public hooks with defaults, `findParamProblem()`, `isBodyUnread()`,
  `registerErrorHandler()` and `markRequestError()`, and protected helpers that it calls or overrides: `authorize`,
  `checkResponse`, `transformResult`, `requestBodyError`, `uploadError`, `errorOf`, `errorStatus` and
  `clientErrorStatus`.
- The optional fields of the metadata classes and of the metadata arguments are typed as optional: `ParamMetadata.name`
  is `string | undefined`, as in `ParamMetadataArgs`, since `@Body()`, `@QueryParams()`, the decorators of
  `createParamDecorator()` and the other decorators that read a whole object give no name.
- `Action` takes the types of its objects as type parameters, `Action<Req = unknown, Res = unknown, Ctx = unknown>`, and
  its `request`, `response` and `context` are `unknown` without them, instead of `any`: code that reads them says which
  framework it expects, as `(action.request as Request).headers` with the `Request` of Express. The checkers, the
  interceptors, the container, the custom parameter decorators and the error hooks receive a plain `Action`.
- `ClassConstructor` and `AnyClass` describe the parameters of a constructor as `never[]` instead of `any[]`. The
  library creates the classes with no arguments; a container that passes some, as `new cls(request)`, casts the class to
  the constructor it calls, as `cls as new (request: Request) => T`.
- `createExecutor(driver, options?)` has no type parameter: a call with a type argument, such as
  `createExecutor<ExpressDriver>(driver)`, no longer compiles. `createServer` keeps its own, which types the application
  it returns.
- `MetadataArgsStorage` reads the shared metadata: each of its arrays, such as `controllers` and `params`, is a
  read-only property that gives the array of the shared data, to which the decorators push, and which no storage can
  replace. `reset()` empties the arrays in place, for every copy of the library, and `new MetadataArgsStorage()` gives
  another view of the same metadata, where 0.x created an empty storage of its own.

#### Validation and parameters

- Parameters are validated with `validate()` of `@kken94/class-validator`. A failed check is a 400
  `ParamValidationError`, a `BadRequestError` named `ParamValidationError`, whose message lists the failed properties,
  such as `Request body is invalid: email (isEmail)`, and whose `errors` have no `target` unless
  `validationError.target` is `true`. A validator that throws is a 500, where 0.x answered 400 with `"errors": {}`.
- The validation errors of the headers, the cookies, the session and the state leave out the values, and the targets
  that hold them all, which a 400 sent to the page scripts of the client: an `Authorization` header, a session cookie,
  the data of the server. The `validation` option of the server does not bring them back, `target: true` included: only
  the `validate` option of the parameter itself does, with `validationError: { value: true }` or `{ target: true }`.
  Those of the body and the query keep their values, and their targets when the options ask for them.
- `@State()` is not validated unless its options turn validation on, as `@Session()` and `@SessionParam()`: the state
  holds what the server put there, such as the user that an authentication middleware found, which 0.x validated like
  the input of a client, without a way to opt out. `@State('user', { validate: true })` validates it.
- `forbidUnknownValues` is no longer forced to `false`, so class-validator's default applies
  ([typestack/routing-controllers#518](https://github.com/typestack/routing-controllers/issues/518)). A validated class
  without rules stops the server at startup.
- Validation is no longer skipped: arrays of classes are validated item by item, and `@Param()` of a class,
  `transformRequest: false` and `classTransformer: false` either validate or stop the server at startup.
- `required` applies to every parameter, those of `createParamDecorator()` and unnamed ones included
  ([typestack/routing-controllers#560](https://github.com/typestack/routing-controllers/issues/560)). It checks the
  value as the request gives it, before conversion: `{}` is missing for `@Body()`, `@QueryParams()`, `@HeaderParams()`,
  `@Params()` and `@CookieParams()`, and an empty list for `@UploadedFiles()`. A required body sent as `{}` is a
  `ParamRequiredError` instead of a validation error.
- The values of the request (`req.query`, `req.params`, the headers and the cookies) are never changed by conversion.
- A `string`, `number`, `boolean` or `Date` parameter takes one value: a list, such as a repeated query parameter, or an
  object, from a JSON body or the extended query parser of Express, is a 400 `ParamNormalizationError`, where 0.x passed
  it to the action. `?limit=1&limit=99999` slipped a list past `limit > 100`, and `{"password": {"$ne": null}}` an
  operator object into a string parameter. Declare the parameter as an array, or give it `isArray: true`, to take a
  list. A single value of such a parameter is a list of one, whatever its JSON type: 0.x wrapped a single string only,
  and passed a single number or boolean of a JSON body, such as `{"ids": 5}`, to the action as it was.
- A `number` parameter takes a finite decimal number, such as `42`, `-1.5` or `2.5e3`, and a `Date` parameter a
  date-time of RFC 3339 with an offset, such as `2026-12-16T10:00:00Z`, whose fields are a real date and time, as
  class-transformer 1.1 converts them: anything else is a 400 `ParamNormalizationError`. 0.x read them with `Number()`
  and `new Date()`, so that a blank string was 0, `0x10` 16 and `Infinity` a number, a date alone such as `2026-12-16`
  was midnight UTC, and `Dec 25 2026` or a date-time without an offset a time in the time zone of the server, which
  differs from one server to the next. The same rules convert the strings of the properties of a class read by
  `@QueryParams()`, `@HeaderParams()`, `@CookieParams()` and `@Params()`.
- A `boolean` parameter takes the empty string as `true` in the query string only, where `?debug` is a flag. Anywhere
  else, a JSON or form body, a header, a cookie, a route parameter, the session or the state, the empty string is a 400
  `ParamNormalizationError`, where 0.x made it `true`, so that `debug=` in a form or an empty header turned a flag on.
- A `string`, `number`, `boolean` or `Date` parameter of a JSON body, such as `@BodyParam('name') name: string`, takes a
  JSON value of its declared type, or a string that converts to it; a `Date` also takes a number. A value of another
  JSON type is a 400 `ParamNormalizationError`, where 0.x passed it to the action: `{"name": 123}` gave a string
  parameter a number, which code such as `Buffer.from()` or a password hash rejected with a 500, and `1` gave a boolean
  parameter a number. The items of a typed list are checked the same way, `null` included.
- The items of an array from the route, the query string, a header or a cookie are strings: an object or a list among
  them, such as `?ids[0][$ne]=x` under the extended query parser of Express, is a 400 `ParamNormalizationError`, where
  0.x passed it to the action. The items of an untyped array from a JSON body keep their JSON types: give the `type`
  option, such as `{ type: String }`, or a class, to check them.
- `defaults.paramOptions` is read by each server when it builds its metadata, instead of being written into the shared
  metadata, where one server's defaults changed another's.
- For an inherited action, each kind of metadata comes from the nearest class that declares it: parameters, response
  decorators, middlewares, interceptors and `@Authorized()`. The decorators of a base class apply to its subclasses
  ([typestack/routing-controllers#1538](https://github.com/typestack/routing-controllers/issues/1538)).

#### Errors

- The JSON body of an error is a problem details object of RFC 9457, sent as `application/problem+json`, and is
  whitelisted. An `HttpError`, of either build, sends `type` (`about:blank`), `title` (the reason phrase of its status,
  left out for a status without one), `status`, `detail` (its message, left out when it is empty or repeats the title)
  and `name`, or what the `toJSON()` of its class returns, and its other fields never go out. Anything else, other
  `Error`s included, is a 500 with
  `{"type":"about:blank","title":"Internal Server Error","status":500,"name":"InternalServerError"}`, which says nothing
  about its cause ([typestack/routing-controllers#479](https://github.com/typestack/routing-controllers/issues/479)).
  Clients that read `message` read `detail`. A `toJSON()` body that is no object, such as a list, goes out as
  `application/json`. `HttpError.toProblemDetails()` gives the problem details, for a `toJSON()` to build on.
- Development mode is on only with `development: true`, and NODE_ENV plays no part: 0.x added the stack whenever
  `NODE_ENV` was not `production`. It adds the stack, and the name and message of other errors, never their fields.
- Error responses have `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`, and none of the headers of the
  action. JSON errors are problem details, and the errors of the other actions `text/plain`, with the message of an
  `HttpError`, its name when the message is empty, the message of a client error, or `Internal Server Error`.
- The errors that no action answers take the format of the actions of the server: those of the global middlewares before
  the routes, the 400 of a route parameter that is not valid percent-encoding, and the requests that no route answers.
  They are problem details on a server whose actions are all JSON, and text on one whose actions are all text; on a
  server with both, text when the `Accept` header of the request prefers `text/plain`, problem details otherwise, with
  `Vary: Accept`.
- `createKoaServer` answers the requests that Koa answered with a 404 in text as the other errors of the server: a path
  that no route matches gets the problem details of a 404 on a JSON server, a method that the route does not take a 405
  with its `Allow` header, and a method that the router does not know a 501. `useKoaServer` leaves them to the
  application.
- Messages no longer quote the request: no URL, query string or value. `Query parameter "limit" is required.`,
  `Authorization is required.`, `Access is denied.` and
  `Given parameter page is invalid: its value cannot be parsed into number.` are examples.
- The error classes no longer call `Object.setPrototypeOf`, so the subclasses of the application are instances of their
  own class and keep their methods
  ([typestack/routing-controllers#552](https://github.com/typestack/routing-controllers/issues/552)). The stack is the
  native one, whose first line is `Name: message`.
- The status of an error response is the code of an `HttpError`, when it is the status of an error, from 400 to 599, or
  the 4xx `status` or `statusCode` of a client error, on both drivers. An `HttpError` with another code, such as 200, a
  3xx without its `Location`, or 100, which never ends, gets a 500, and an `errorFormatter` response with such a status
  is replaced by the default response. A client error is one with `expose: true`, as http-errors and Koa's
  `context.throw()` make them, or one raised while the request was checked, before the action ran: by a middleware
  before the action, the `authorizationChecker`, the `currentUserChecker` or a parameter decorator, as the 401 of
  express-jwt or passport. It sends its problem details, with its message as the `detail` only when it is exposed, since
  such a message may quote the request. Anything else, `undefined` and `null` included, is a 500: a 4xx on another error
  of the action, such as the one axios puts on its errors, describes the answer of another server.
- The default error handler of Express is registered after the routes: the error middlewares of the application run
  first and can answer
  ([typestack/routing-controllers#144](https://github.com/typestack/routing-controllers/issues/144)). It no longer
  passes the error on after answering, so Express neither logs it nor closes the connection
  ([typestack/routing-controllers#281](https://github.com/typestack/routing-controllers/issues/281)).
- An error that comes once the response started, such as the failure of a stream after its first byte, or of an
  `@UseAfter()` middleware after Express answered, is not answered: Express closes a response cut short, so that the
  client sees a failure rather than a short body, and the `onLateError` option receives the error. With
  `defaultErrorHandler: false`, the failure of a stream goes to the error middlewares of the application on Express,
  after its first byte too.
- In an application or router that `createExpressServer` or `createExpressRouter` creates, the default error handler
  also answers the errors that Express raises before an action starts, such as the 400 of its router for a parameter
  that is not valid percent-encoding. Express's own handler answered it with an HTML page that quoted the parameter, and
  with the stack unless NODE_ENV was `production`. With `useExpressServer`, they go on to the application.

#### Request pipeline and responses

- Each action runs its steps in this order, on both drivers: the route guard, the body parser, the authorization check,
  the uploads, the `@UseBefore()` middlewares, the action, the `@UseAfter()` middlewares
  ([typestack/routing-controllers#697](https://github.com/typestack/routing-controllers/issues/697),
  [typestack/routing-controllers#794](https://github.com/typestack/routing-controllers/issues/794),
  [typestack/routing-controllers#749](https://github.com/typestack/routing-controllers/issues/749)). A `@UseBefore()`
  middleware no longer runs for unauthorized requests: one that set `request.user` for the checker must move to a global
  middleware or into the checker.
- Controllers are registered in the order of the `controllers` list, then the actions in the order of each class, so the
  order of the imports no longer decides which route answers
  ([typestack/routing-controllers#774](https://github.com/typestack/routing-controllers/issues/774),
  [typestack/routing-controllers#1307](https://github.com/typestack/routing-controllers/issues/1307)). Global
  interceptors of equal priority run in list order, where 0.x reversed it.
- `routePrefix` is normalized once: `api/v1`, `/api/v1/` and `/api//v1` all mean `/api/v1`, for the routes and for the
  global middlewares, on both drivers
  ([typestack/routing-controllers#1298](https://github.com/typestack/routing-controllers/issues/1298)). A prefix with
  route syntax stops the server. On Koa, global middlewares run only under the prefix, where 0.x ran them for every
  path, and in every letter case that the router matches.
- Koa parses the body only for the actions that read it, instead of every request of the application, whatever the
  method of the request, as Express does: the methods of `@Method()` and `@All()`, such as `REPORT`, `SEARCH` or
  `PROPFIND`, included.
- JSON actions take JSON bodies only, on both drivers: those of the JSON media types of @koa/bodyparser,
  `application/json`, `application/json-patch+json`, `application/vnd.api+json`, `application/csp-report`,
  `application/reports+json` and `application/scim+json`, which Express now takes too, where it took `application/json`
  alone. A body of another media type, such as a form or a text, to a JSON action that reads the body is a 415
  `UnsupportedMediaTypeError`, unless a middleware read it before. On Koa, 0.x parsed forms for JSON actions, so that
  any page could post a form, with the cookies of its user, into the `@Body()` of an action; Express gave the action no
  body. Forms are opt-in: `@Body({ options: { enableTypes: ['json', 'form'] } })` on Koa, a middleware such as
  `express.urlencoded()` on Express. Requests without a body are not affected.
- The application that `createExpressServer` creates does not send `X-Powered-By: Express`; `app.enable('x-powered-by')`
  turns it back on. `useExpressServer` leaves the settings of the application alone.
- `@Redirect()` templates fill `:name` placeholders with encoded values, instead of template-url: `../admin` becomes
  `..%2Fadmin`. A missing or non-scalar value is a 500.
- Uploads have default limits: 10 MiB per file, one file per `@UploadedFile()` and ten per `@UploadedFiles()`, 100
  fields, and as many parts as files and fields together. A request over a limit is a 413 `PayloadTooLargeError`, and
  the other errors of multer a 400, as is a multipart body that cannot be read, such as one cut short, which 0.x
  answered as a 500. The names of the fields nest 5 levels deep at most, and their array indexes go up to 100, where
  multer allows any: a field such as `tags[4294967294]`, in a few hundred bytes, made a list of four billion places,
  which blocked the process for a minute when the application walked it. A field name over them is a 400. Limits given
  as a function of the request, as multer allows, get the defaults too.
- Errors of the body parser are a 400, a 413 or the parser's own 4xx, in the format of the action and with fixed
  messages, instead of an HTML or text page.
- On Koa, a string returned by a JSON action is sent as a JSON string, and `@ContentType()` text types get their
  charset, as on Express.
- A request that an action answered ends after the `@UseAfter()` middlewares and the global `after` middlewares, on both
  drivers, whether its route has parameters or not: the routes and middlewares that the application registers after
  routing-controllers, such as a 404 handler, see only the requests that no action answered, and no longer need to check
  `headersSent` ([typestack/routing-controllers#1356](https://github.com/typestack/routing-controllers/issues/1356),
  [typestack/routing-controllers#1510](https://github.com/typestack/routing-controllers/issues/1510)). A middleware of
  the application that must see them becomes a global `after` middleware.
- On Koa, the errors of a middleware function of an action are answered in the format of the action, as those of a
  middleware class and as on Express, instead of by Koa's own handler.
- A result with a `pipe()` method that is not a stream, such as an RxJS Observable, goes out as JSON on both drivers,
  where Express answered a 500. A stream is what Koa takes for one: a Node.js stream, a web `ReadableStream`, or a
  readable stream of another library with the methods and fields of a Node.js `Readable`.
- The status of a result follows the same rules on both drivers. A redirect takes the 3xx status of `@HttpCode()`, else
  a 302, where Express always sent a 302, and Koa the status of `@HttpCode()`, even a 201, or the status of `@OnNull()`,
  `@OnUndefined()` and their defaults for a redirect whose action returned nothing, such as a 204 without its
  `Location`. A page of `@Render()` takes the status of `@HttpCode()`, else a 200, where a `null` result was a 204
  without the page on Express. The error classes of `@OnNull()` and `@OnUndefined()` are thrown for the redirects and
  the pages too, as Express did. `null` is a 204, or the status of `@OnNull()` or of the default, whatever `@HttpCode()`
  says, where Koa sent the status of `@HttpCode()`.
- On Koa, a JSON action sends a `null` result as the JSON `null` when its status has a body, such as the 404 of
  `@OnNull(404)`, instead of an empty body, and `undefined` with an empty body, instead of the reason phrase of the
  status, such as `Created`, as on Express.
- Express sends a `Buffer`, another typed array or a stream without `@ContentType()` as `application/octet-stream`, as
  Koa does, instead of without a `Content-Type`, which let browsers sniff the bytes, such as those of an uploaded file,
  as HTML.
- On Koa, a route parameter that is not valid percent-encoding, such as `/users/%E0%A4%A`, is a 400 before any step of
  the action runs, as on Express, instead of reaching the action as written, for regular expression routes as for the
  others.
- A base route without any slash, or with none but those at its end, such as `@Controller('users')` and
  `@Controller('users/')`, gets its leading slash, in front of a string route as in front of a regular expression: under
  `routePrefix: '/api'`, the string routes of the first moved from `/apiusers`, where the global middlewares did not run
  on Express, to `/api/users`, and without a prefix, from routes that no request reached to `/users`.
- A base route loses its trailing slashes in front of a route that starts with a slash, as the route prefix does, on
  both drivers and in `routingControllersToSpec`: `@Get('/list')` in `@Controller('/users/')` moved from `/users//list`,
  which `/users/list` never reached, to `/users/list`, under a prefix too, and `@Get(/\/(\d+)/)` there from `/users//42`
  to `/users/42`. The routes of `@Controller('/')` that start with a slash are those of `@Controller()`. In front of the
  empty route, and of a regular expression that does not start with a slash, a base route that ends with slashes keeps
  one: `@Get()` in `@Controller('/users/')` is still the route `/users/`, and `@Get(/(\d+)/)` there still answers
  `/users/42`.
- No route answers a path glued to the route prefix, where the global middlewares of the prefix do not run: after the
  prefix, the path ends or goes on with a slash, whatever a regular expression route matches. Under
  `routePrefix: '/api'`, `@Get(/(?:users|posts)/)` in `@Controller()` answered `/apiusers`, and answers nothing now:
  `@Get(/\/(?:users|posts)/)` answers `/api/users`. An expression that lacks its slash for certain stops the server, as
  described under Checks at startup.
- On Koa, a strict router given to `KoaDriver` answers a string route that ends with a slash only with it, as a strict
  router does on Express: `@Get('/')` in `@Controller('/users')` moved from `/users` to `/users/`. A default router
  still answers both.

#### Checks at startup

A misconfiguration that 0.x found per request, or never, stops the server when it starts:

- One `ParamConfigurationError` lists every parameter that cannot work, with its fix: an unknown type, because
  reflect-metadata is missing or loaded late, or because the compiler emitted no decorator metadata
  ([typestack/routing-controllers#1204](https://github.com/typestack/routing-controllers/issues/1204)); `Function` from
  `import type`; `Object` on a parameter read from a string; a class-typed `@Param()`; `classTransformer: false` with
  validation; a validated class without rules; `@ValidateNested()` without a class; `@CurrentUser()` without a
  `currentUserChecker`; `@State()` on Express; uploads without the `multer` option; a class read from strings, through
  `@QueryParams()`, `@HeaderParams()`, `@CookieParams()` or `@Params()`, whose properties have no recorded types because
  its module was evaluated before reflect-metadata; `whitelist` without `forbidNonWhitelisted` on an action with
  `transformRequest: false`, whose plain value the whitelist cannot strip; a class of `@HeaderParams()`,
  `@CookieParams()` or a validated `@Session()` with `whitelist` and `forbidNonWhitelisted`, which would refuse every
  request, since requests carry headers and cookies that the class does not declare, and the session middlewares give
  every session fields of their own, such as `cookie` with express-session and `isNew` with koa-session.
- `@Authorized()` without an `authorizationChecker` throws `AuthorizationCheckerNotDefinedError`.
- A `cors` or `multer` option that is not a function, a `bodyParser` option that does not hold the options of the
  parsers of the driver, a class list that holds a string, a route prefix with route syntax, a router with a prefix of
  its own given to `KoaDriver`, a route method that the router does not know, a `responseValidation` with `whitelist`
  and without `forbidNonWhitelisted`, and the removed options throw a `TypeError`.
- The route of an action without its leading slash, such as `@Get('list')` in `@JsonController('/users')`, which 0.x
  glued to the base route as `/userslist`, throws a `TypeError` that names the controller, the action and the fix, on
  both drivers and in `routingControllersToSpec`. So does `@Get('list')` in `@Controller('/users/')`, which 0.x served
  as `/users/list`: the fix, `@Get('/list')`, answers `/users/list`, since the base route loses its trailing slash. An
  optional part that starts with a slash, as in `@Get('{/:id}')`, gives the route its slash; the empty route is the base
  route itself.
- A route that does not start with `/` once the base route of its controller is in front of it, such as any route of
  `@Controller('api/users')`, a string or a regular expression, throws a `TypeError` that names the controller, the
  action and the fix, on both drivers and in `routingControllersToSpec`, under a prefix too: no request reached it, and
  under a prefix a string route was glued to the prefix. An optional part that starts with a slash gives a string route
  its slash there too, as `@Get('{/:id}')` in `@Controller()` does.
- A regular expression route behind a base route with route syntax, such as any of `@Controller('/users/:id')`, throws
  such a `TypeError` too. The base route is plain text in front of an expression, so that the route answered no user:
  the parameter goes in the expression, as a named group.
- In a controller without a base route, a regular expression that starts for certain with something else than a slash
  throws such a `TypeError` too: `@Get(/^users$/)`, which no request reached, and, under a prefix, `@Get(/users/)`,
  which 0.x glued to it as `/apiusers`. One whose start does not tell, such as a group or a character class, does not.
- With `responseValidation`, a class of `@ResponseSchema()` without validation rules, while `forbidUnknownValues` is on,
  its default, or with a `@ValidateNested()` property without a class, throws a `TypeError` that lists each action and
  the fix: every response of the action would fail its validation and get a 500, or leave the property unchecked.
- An `errorFormatter` or `onLateError` option that is not a function, and an `authorizationChallenge` that is not the
  value of a header, throw a `TypeError`.
- `@HttpCode()`, `@OnNull()` and `@OnUndefined()` with a number outside the integers from 100 to 999 throw a `TypeError`
  when they are applied.

#### OpenAPI, for users of routing-controllers-openapi 5.0.1

- Import from `@kken94/routing-controllers/openapi`. Its only dependency is path-to-regexp 8, the parser of Express 5
  and @koa/router, where 5.0.1 needed lodash.capitalize, lodash.merge, lodash.startcase, openapi3-ts, path-to-regexp 6,
  reflect-metadata and tslib. It does not import reflect-metadata.
- `routingControllersToSpec(options, { document })` replaces
  `routingControllersToSpec(storage, options, additionalProperties)`. It documents the routes the drivers register, from
  the same options: inherited actions, the `controllers` list, `routePrefix` and `defaults.paramOptions`. Passing the
  storage throws a `TypeError` that shows the new signature.
- The output is OpenAPI 3.1, `openapi: '3.1.1'` unless `document.openapi` says otherwise: the README converts it to 3.0
  with a script of its own, which prepares the constructs that @apiture/openapi-down-convert 0.14 cannot convert, and
  then that converter, and lists what changes in the conversion. Component schemas are generated with
  `@kken94/class-validator/json-schema` for the classes the routes reference and those of `schemas.classes`. A `$ref` to
  a missing schema, two classes with one schema name, and an `Output` name that another schema has each throw a
  `TypeError`.
- `@OpenAPI()` objects merge key by key. Arrays replace, except `parameters`, which merge by `in` and `name`, and a
  `schema` replaces. `@OpenAPI()` applies after `@ResponseSchema()`. Function patches receive the route as
  `{ action, path, method }`.
- `@OpenAPI()` and `@ResponseSchema()` check their arguments when they are applied, and throw a `TypeError` for an
  invalid one. An inherited action takes each kind of them from the nearest class, class-level ones included, instead of
  concatenating them.
- Built-in types are described inline, not as `$ref`. `isArray` gives an array. A class-typed query, header or cookie
  parameter, and a `@Param()` of `any` or `Object`, are described as JSON. Cookies, `@Params()`, `@CookieParams()` and
  several `@QueryParams()` are documented. Several schemas for one status and media type give a `oneOf`.
- Optional path groups give one path each, and the operationIds of the second and later paths get `_1`, `_2`. RegExp
  routes, `@All` and methods outside OpenAPI 3.1 are skipped and reported through `onSkip`. Two actions on one path, two
  operations with one operationId, an empty parameter name and the syntax of path-to-regexp 6 throw a `TypeError`.
- Response descriptions default to the reason phrase of the status. 204 and 304 have no content.
- Every operation describes the error responses of the default error handler, `4XX` and `5XX`: the problem details of a
  JSON action as `application/problem+json`, with the `ProblemDetails` and `ValidationError` component schemas, and text
  for the others. An operation that describes a range or a `default` response keeps its own, and a schema or a class of
  the same name replaces the generated ones.
- The files of an upload are `{ type: 'string', format: 'binary', contentMediaType: 'application/octet-stream' }`, and
  the multipart body has an Encoding Object with `contentType: 'application/octet-stream'` for each file field: OpenAPI
  3.1 reads a string part as text otherwise, and `format: binary` keeps the file pickers of the tools and the conversion
  to 3.0.
- New options: `authorized`, `operation`, `operationId`, `onSkip`, `schemas`.
- Removed: `IRoute`, `parseRoutes`, `applyOpenAPIDecorator`, `getOpenAPIMetadata`, `setOpenAPIMetadata`, `OpenAPIParam`
  (now `OperationPatch`), the `get…` helpers and the openapi3-ts types.

### Added

- `@kken94/routing-controllers/openapi`: the OpenAPI generation of routing-controllers-openapi 5.0.1 by Aleksi Pekkala
  ([epiphone](https://github.com/epiphone)), MIT License, rewritten for OpenAPI 3.1 on the metadata the server reads,
  with path-to-regexp 8 as its only dependency
  ([typestack/routing-controllers#11](https://github.com/typestack/routing-controllers/issues/11)).
- The `errorFormatter` option, which shapes every error response, its status, body and headers, and the `ErrorFormatter`
  and `ErrorResponse` types
  ([typestack/routing-controllers#769](https://github.com/typestack/routing-controllers/issues/769)). A promise it
  returns gets the default response, and its rejection is caught. The `Content-Type` of its headers gives the media type
  of its body.
- The `ProblemDetails` type, the body of the JSON error responses, and `HttpError.toProblemDetails()`, which gives those
  of an error, for the `toJSON()` of a subclass to build on, as `{ ...this.toProblemDetails(), orderId }`.
- The `headers` option of the error classes, in `HttpErrorOptions`, such as the `Allow` of a `MethodNotAllowedError` or
  the `WWW-Authenticate` of an `UnauthorizedError`, which the response carries, but the headers that only the server may
  write. A client error whose message is exposed, such as one of Koa's `context.throw()`, sends its `Allow`,
  `Retry-After` and `WWW-Authenticate`.
- The `authorizationChallenge` option, the `WWW-Authenticate` of the 401 responses without one.
- The `onLateError` option and the `LateErrorHandler` type: the errors that come once the response started, which no
  response can carry anymore, for the application to log them.
- `notFoundHandler()` on `@kken94/routing-controllers/express`, with the `NotFoundHandlerOptions` type: the problem
  details of a 404, for an application to register after its routes. `KoaDriver.answerUnmatchedRequests()`, which
  `createKoaServer` calls, answers the requests that Koa leaves without an answer in an application of your own, and
  leaves alone those that a step answers on the Node.js response itself, with `context.respond = false`.
- The `development` option, and the `cors` and `multer` options of the drivers.
- The `responseValidation` option, which validates the JSON results of the actions against the classes of their
  `@ResponseSchema()`, and `ResponseValidationError`, which a result that matches none of them gives
  ([typestack/routing-controllers#745](https://github.com/typestack/routing-controllers/issues/745)). It validates the
  results and never changes them: `whitelist` without `forbidNonWhitelisted`, which would strip nothing, is a startup
  error.
- `createExpressRouter`, an Express router for an application to mount, which merges the parameters of its mount path
  ([typestack/routing-controllers#1352](https://github.com/typestack/routing-controllers/issues/1352)).
  `useExpressServer` also takes a router of the application.
- The `type` option on every parameter decorator that carries a value, and `isArray`. `@Param()`, `@HeaderParams()`,
  `@CookieParams()` and `@State()` take options.
- `ParamValidationError`, whose `toJSON()` gives its problem details with `errors` and `paramName`, and whose message
  lists the failures ([typestack/routing-controllers#205](https://github.com/typestack/routing-controllers/issues/205)).
- `ParamConfigurationError`, with the list of `problems`, `PayloadTooLargeError`, and `UnsupportedMediaTypeError`, the
  415 of a JSON action to a body of another media type.
- `ParamDepthExceededError`, the 400 of a value nested more deeply than class-transformer builds or class-validator
  validates: 64 levels, unless their `maxDepth` option says otherwise. Its `maxDepth` is the limit, and its `cause` the
  error of the library. Such a value, made to exhaust the stack of the server, gave a 500 in 0.x.
- The `schema` option of the parameter decorators, which validates a value of the request with any
  [Standard Schema](https://standardschema.dev) validator, such as those of zod, valibot or ArkType: the action receives
  what the schema returns, and a rejected value is a 400 `ParamSchemaError` whose `errors` lists the issues. The OpenAPI
  document describes such a parameter with the JSON Schema of its validator, from Standard JSON Schema. The
  `StandardSchemaV1`, `StandardJSONSchemaV1` and `SchemaIssue` types.
- Every error class is exported from the root, and `instanceof` recognizes the errors of both builds. Every constructor
  takes `ErrorOptions`, for a `cause`, and the HTTP errors take `HttpErrorOptions`, with `headers` too.
- The types of the options of `@Controller()` and of the action decorators, `ControllerOptions` and `HandlerOptions`,
  and the types of the members of the metadata classes and of `getMetadataArgsStorage()`: `ActionType`,
  `ResponseHandlerType` and the `*MetadataArgs` interfaces, such as `ActionMetadataArgs` and `ParamMetadataArgs`.
- The `AnyClass`, `ClassOrMethodDecorator`, `ParamDecorator`, `ParamProblem`, `ParamConversion` and `ParamType` types,
  and on the driver entries `ExpressServerOptions`, `ExpressMulter`, `ExpressUploadField`, `KoaServerOptions`,
  `KoaMulter` and `KoaUploadField`.
- The `bodyParser` option of the servers, which sets the options of the body parsers for every action, such as their
  limits: on Express, `{ json, text }`, the options of `express.json()` and `express.text()`; on Koa, the options of
  @koa/bodyparser. The limits of each driver are documented, with the 413 of a larger body. `@BodyParam()` takes
  `options`, as `@Body()` does: the options of the body decorators of an action are merged, over those of the server.
  The `BodyParamOptions`, `ExpressBodyParserOptions` and `KoaBodyParserOptions` types.

### Changed

- The package ships no source maps
  ([typestack/routing-controllers#1429](https://github.com/typestack/routing-controllers/issues/1429)).
- Development needs Node.js `^22.22.1 || >=24` and uses TypeScript 6.0 in strict mode, Jest 30, ESLint 10 with its
  recommended rules and the strict type-checked rules of typescript-eslint, Prettier 3, husky 9 and lint-staged 17. The
  tests start their servers on free ports of the loopback address, never connect outside the machine, run in parallel,
  in a random order and in a time zone behind UTC, use `fetch`, and cover both drivers where the scenario allows. CI
  runs them on Node.js 22.12.0 and on the newest 22, 24 and 26, in UTC, and with the lowest versions of the peer
  dependencies. CI also installs the packed package in an empty project, compiles the README examples against it with
  TypeScript 5.6, 6.0 and 7, and loads every entry and creates a server with each driver on Node.js 22.12.0, Bun and
  Deno.
- Commits run secretlint, Prettier and ESLint on the staged files, and commitlint on the message. CI also audits the
  production dependencies, their licenses and the lowest versions of the peer dependencies, checks the TSDoc comments
  with TypeDoc and the unused code with Knip, keeps the tarball within a size budget, and lints the GitHub Actions files
  with actionlint and zizmor.
- Releases are published on npm from GitHub Actions with trusted publishing and provenance, from a tag that the
  maintainer signs with an SSH key of their GitHub account: the release workflow refuses any other tag. Each GitHub
  release carries the tarball, its SBOM in CycloneDX format and their SHA-256 checksums. The release and the package
  checks pack the tarball with one script, which leaves out of its package.json the install scripts, such as `prepare`,
  that npm warns about when the allowScripts of a project does not cover them: as in 0.11.3, the package has none.

### Fixed

- A rejected asynchronous error middleware reaches the next error handler instead of leaving the request hanging
  ([typestack/routing-controllers#1561](https://github.com/typestack/routing-controllers/issues/1561)), based on
  [typestack/routing-controllers#1562](https://github.com/typestack/routing-controllers/pull/1562) by
  [lfhwnqe](https://github.com/lfhwnqe). Each step of the pipeline handles its own failures, so none is handled twice.
- Global middlewares run under a route prefix without a leading slash, on Express and now on Koa
  ([typestack/routing-controllers#1298](https://github.com/typestack/routing-controllers/issues/1298)), based on
  [typestack/routing-controllers#1560](https://github.com/typestack/routing-controllers/pull/1560) by
  [lfhwnqe](https://github.com/lfhwnqe).
- A required parameter of `createParamDecorator()` answers 400 when its value is missing
  ([typestack/routing-controllers#560](https://github.com/typestack/routing-controllers/issues/560)), based on
  [typestack/routing-controllers#1559](https://github.com/typestack/routing-controllers/pull/1559) by
  [lfhwnqe](https://github.com/lfhwnqe).
- Inherited actions keep their parameters, middlewares, interceptors and response decorators
  ([typestack/routing-controllers#1538](https://github.com/typestack/routing-controllers/issues/1538)), based on
  [typestack/routing-controllers#1558](https://github.com/typestack/routing-controllers/pull/1558) by
  [lfhwnqe](https://github.com/lfhwnqe).
- A required `@UploadedFiles()` without files answers 400 instead of running the action, from
  [typestack/routing-controllers#1557](https://github.com/typestack/routing-controllers/pull/1557) by Suresh Kumar Saini
  ([suresh-saini](https://github.com/suresh-saini)).
- Controllers are registered in the order of the list
  ([typestack/routing-controllers#774](https://github.com/typestack/routing-controllers/issues/774)), based on
  [typestack/routing-controllers#775](https://github.com/typestack/routing-controllers/pull/775) by Ian Anderson
  ([getfatday](https://github.com/getfatday)).
- The authorization check, the body parser and the uploads run before the `@UseBefore()` middlewares
  ([typestack/routing-controllers#697](https://github.com/typestack/routing-controllers/issues/697)), the order that
  [typestack/routing-controllers#795](https://github.com/typestack/routing-controllers/pull/795) by
  [cojack](https://github.com/cojack) proposed.
- The container receives the request for the middlewares it creates, as for controllers and interceptors, based on
  [typestack/routing-controllers#1034](https://github.com/typestack/routing-controllers/pull/1034) by Alen Kralj
  ([alenkralj](https://github.com/alenkralj)).
- An action that answered by itself, through `@Res()` or `@Ctx()`, is left alone: on Express, a returned response or
  sent headers; on Koa, a returned context or response, a body already set, sent headers or `respond === false`. 0.x
  crashed the process when an Express action wrote through `@Res()` and returned `undefined`. Based on
  [typestack/routing-controllers#845](https://github.com/typestack/routing-controllers/pull/845) by
  [Leechael](https://github.com/Leechael).
- Express: a returned stream that fails no longer crashes the process. A failure before the first byte is answered as an
  error of the action; after it, the response is cut. The stream is destroyed when the client leaves. A stream of the
  legacy `Stream` class, without `destroy()`, is wrapped in a `Readable`.
- Koa: an error of a global middleware goes through the error handling of routing-controllers, as on Express, instead of
  Koa's own handler, which answered an `UnauthorizedError` as a 500. An error of `context.throw()` keeps its 4xx status
  and message there.
- Express: an `HttpError` or a client error that a global middleware passes to `next` goes to the error handling of
  routing-controllers, as one it throws. Express's own handler answered an `HttpError` as a 500, with its stack trace
  unless NODE_ENV was `production`. Other errors passed to `next` still go on to the error middlewares as they are.
- A request that two routes match, such as `/users/me` before `/users/:id`, runs the global `after` middlewares, where
  the second route stopped the request.
- Two `@UploadedFile()` parameters on one action work: one multer runs per action.
- The errors of uploads and of the body parser go through the error handler, in the format of the action.
- A synchronous error while reading a parameter goes through the error handler.
- A rejection with `undefined` or `null` is a 500, instead of a `TypeError` inside the error handler.
- A named parameter reads an own property of its object: `@BodyParam('constructor')`, `@HeaderParam('toString')` and the
  other named parameters received a function of the prototype of their object, which satisfied `required`.
- Validation no longer changes an instance that the application made: a value that already is an instance of the class
  of its parameter, such as a user that a cache shares through the session or the state, is validated as it is, without
  `whitelist` and `forbidNonWhitelisted`, which deleted the properties it does not declare, for this request and the
  later ones.
- Regular expression routes work with flags, with the anchors of each of their alternatives and with a route prefix, and
  Koa gives their captures as parameters.
- `errorOverridingMap` crashed the process; `errorFormatter` replaces it.
- The message of an error sent as text can no longer be read as HTML, which made a reflected XSS on Express.
- The values of a `@Redirect()` template are encoded, so a value can no longer add a segment, a query or a host:
  `@Redirect(':url')` with `//evil.example` no longer leaves the site, and `0` is a value like any other. A string that
  the action returns is still the whole target.
- A class-typed query parameter given several times is parsed and validated value by value, instead of answering 400.
- OpenAPI: sibling optional groups, such as `/a{/:b}{/:c}`, give the paths that the routers bind, `/a`, `/a/{b}` and
  `/a/{b}/{c}`, instead of a `TypeError` about `/a/{c}`, which no request reaches.
- Two servers with different `defaults` no longer share them.
- Express: an error with a 4xx status that a `@UseBefore()` middleware class passes to `next`, such as the 401 of
  express-jwt, keeps its status, as one that it throws or that a middleware function passes, instead of a 500.
- Express: a template that renders nothing is sent as an empty page, where the request was left open.
- Koa: a compressed body that cannot be decompressed, such as a corrupt or truncated one, is a 400 `BadRequestError`, as
  on Express, instead of a 500. A failure of the body parser without a status is a fault of the request on both drivers.
- A required `@CurrentUser()` answers an anonymous request with its 401 before the other parameters are read and
  validated, where the 400 of an invalid body, which tells what the action expects, could answer first, depending on how
  long the `currentUserChecker` took.
- `@Get()` in a controller without a base route, on a server without a prefix, has the route `/`, instead of an empty
  one that a strict router never answered.
- A regular expression route with the `g` or `y` flag answers every request without a prefix or a base route in front of
  it, as with one, where its state made it miss one request in two.
- A parameter decorator that reads a named value, called without its name from JavaScript, reads no value, where 0.x
  read the key `undefined` of the request: a `@HeaderParam()` without a name failed every request with a 500, and an
  upload decorator without a name took the files of the field `undefined`, which is now refused as an unexpected field.
  The OpenAPI document leaves such parameters out.
- An `ActionMetadata` created without options, as a driver or a tool of the application can create one, has empty
  options instead of none, so that its parameters can be created: the metadata builder passes the merged options of the
  controller and of the action to its constructor.
- These reports work in this version, each with a test in `test/functional/upstream-issues.spec.ts` on both drivers:
  HEAD on a GET route
  ([typestack/routing-controllers#114](https://github.com/typestack/routing-controllers/issues/114)), a CORS preflight
  through the `cors` option
  ([typestack/routing-controllers#388](https://github.com/typestack/routing-controllers/issues/388)), one method on the
  routes of two decorators
  ([typestack/routing-controllers#1345](https://github.com/typestack/routing-controllers/issues/1345)), route parameters
  converted to their type
  ([typestack/routing-controllers#1157](https://github.com/typestack/routing-controllers/issues/1157)), string and
  numeric enums in the query string
  ([typestack/routing-controllers#527](https://github.com/typestack/routing-controllers/issues/527)), `@QueryParams()`
  of `any` ([typestack/routing-controllers#924](https://github.com/typestack/routing-controllers/issues/924)), `@Res()`
  on Koa ([typestack/routing-controllers#1206](https://github.com/typestack/routing-controllers/issues/1206)), a
  placeholder in the query of a `@Redirect()` template
  ([typestack/routing-controllers#533](https://github.com/typestack/routing-controllers/issues/533)), a validated list
  of files ([typestack/routing-controllers#585](https://github.com/typestack/routing-controllers/issues/585)) and the
  files of two fields on one action
  ([typestack/routing-controllers#662](https://github.com/typestack/routing-controllers/issues/662)).

### Credits

The fixes above use the code or the ideas of these pull requests to typestack/routing-controllers, and the reports
behind them:

- Suresh Kumar Saini ([suresh-saini](https://github.com/suresh-saini)):
  [#1557](https://github.com/typestack/routing-controllers/pull/1557), applied as is with its test.
- [lfhwnqe](https://github.com/lfhwnqe): [#1558](https://github.com/typestack/routing-controllers/pull/1558) and
  [#1559](https://github.com/typestack/routing-controllers/pull/1559), rewritten with their tests adapted;
  [#1560](https://github.com/typestack/routing-controllers/pull/1560) and
  [#1562](https://github.com/typestack/routing-controllers/pull/1562), rewritten; and the report
  [#1561](https://github.com/typestack/routing-controllers/issues/1561).
- Alen Kralj ([alenkralj](https://github.com/alenkralj)):
  [#1034](https://github.com/typestack/routing-controllers/pull/1034).
- [Leechael](https://github.com/Leechael): [#845](https://github.com/typestack/routing-controllers/pull/845).
- Ian Anderson ([getfatday](https://github.com/getfatday)):
  [#775](https://github.com/typestack/routing-controllers/pull/775) and the report
  [#774](https://github.com/typestack/routing-controllers/issues/774).
- [cojack](https://github.com/cojack): [#795](https://github.com/typestack/routing-controllers/pull/795) and the report
  [#794](https://github.com/typestack/routing-controllers/issues/794).
- Amwey ([AmweyInc](https://github.com/AmweyInc)): the test cleanups of
  [#1563](https://github.com/typestack/routing-controllers/pull/1563).
- The reports [#1538](https://github.com/typestack/routing-controllers/issues/1538) by
  [mschmitz-personal](https://github.com/mschmitz-personal),
  [#560](https://github.com/typestack/routing-controllers/issues/560) by [prodigga](https://github.com/prodigga) and
  [#1298](https://github.com/typestack/routing-controllers/issues/1298) by
  [michaelseibt](https://github.com/michaelseibt).
- Aleksi Pekkala ([epiphone](https://github.com/epiphone)) and the contributors of
  [routing-controllers-openapi](https://github.com/epiphone/routing-controllers-openapi), for the OpenAPI generation.

## [0.11.3](https://github.com/typestack/routing-controllers/compare/v0.11.2...v0.11.3) (2025-09-05)

### Changed

- update dependencies to fix security vulnerabilities
- update various dev-dependencies

## [0.11.2](https://github.com/typestack/routing-controllers/compare/v0.11.1...v0.11.2) (2025-03-04)

### Changed

- Reverted `CurrentUserChecker` generic

## [0.11.1](https://github.com/typestack/routing-controllers/compare/v0.11.0...v0.11.1) (2025-02-18)

### Changed

- Fixed `Render` decorator for Koa

## [0.11.0](https://github.com/typestack/routing-controllers/compare/v0.10.4...v0.11.0) (2025-02-14)

### Changed

- `cookie` package updated to `1.0.2` from `0.5.0`
- `glob` package updated to `11.0.0` from `10.2.2`
- `reflect-metadata` package updated to `0.2.2` from `0.1.13`
- Introduced `UnprocessableEntityError`
- Dropped support for node versions below 20

## [0.10.4](https://github.com/typestack/routing-controllers/compare/v0.10.3...v0.10.4) (2023-04-17)

### Changed

- `glob` package updated to `10.1.0` from `10.2.2`

### Fixed

- Fixed koa trailing slash handling
- Fixed controller method inheritance

## [0.10.3](https://github.com/typestack/routing-controllers/compare/v0.10.2...v0.10.3) (2023-04-17)

### Changed

- `glob` package updated to `10.1.0` from `8.1.0`
- `koa` package updated to `2.14.2` from `2.14.1`
- `koa-bodyparse` package updated to `4.4.0` from `4.3.0`
- updated various dev dependencies

### Fixed

- Fixed koa uploaded file accessor

## [0.10.2](https://github.com/typestack/routing-controllers/compare/v0.10.1...v0.10.2) (2023-03-06)

### Changed

- `glob` package updated to `8.1.0` from `8.0.3`
- `body-parser` package updated to `1.20.2` from `1.20.1`
- `multer` package updated to `1.4.5-lts.1` from `1.4.4`
  - Note: This fixes vulnerability CVE-2022-24434
- updated various dev dependencies

### Fixed

- Added normalization to glob pattern resolver to fix Windows paths

## [0.10.1](https://github.com/typestack/routing-controllers/compare/v0.10.0...v0.10.1) (2023-01-13)

### Changed

- `class-validator` package updated to `0.14.0` from `0.13.2`
  - Note: class-validator 0.14.0 enables `forbidUnknownValues` by default, but this is overridden in routing-controllers
    to prevent a breaking change. You can still enable it like before.
- `koa` package updated to `2.14.1` from `2.13.4`
- updated various dev dependencies

## [0.10.0](https://github.com/typestack/routing-controllers/compare/v0.9.0...v0.10.0) (2022-12-9)

### Added

- `isArray` option for `@QueryParam`

### Changed

- `class-transformer` package updated to `0.5.1` from `0.3.1`
- `class-validator` package updated to `0.13.2` from `0.12.2`
- `cookie` package updated to `0.5.0` from `0.4.0`
- `glob` package updated to `8.0.3` from `7.1.4`
- `express` package updated to `4.18.2` from `4.17.1` and moved to `optionalDependencies`
- `express-session` package updated to `1.17.1` from `1.17.3` and moved to `optionalDependencies`
- `body-parser` package updated to `1.20.1` from `1.19.0`
- `multer` package updated to `1.4.4` from `1.4.2`
- `koa` package updated to `2.13.4` from `2.8.2`
- `koa-multer` package replaced with `@koa/multer`
- `koa-router` package replaced with `@koa/router`
- updated various dev dependencies

### Fixed

- Fixed parsing uuid as route parameter
- Fixed `target` property not set during controller inheritance
- Fixed `NaN` check for number route parameters
- Added missing null value handling in parameters
- Fixed middlewares not using the defined route prefix

## 0.9.0

### Features

- Add support for wildcard "all" routes (ref [#536])
- Controller inheritance - Added missing tests, code samples, and updated documentation (ref [#578][#301])
- Added a useResponseClassTransformer global option (ref [#329])
- Through [#329], it should now be possible to use classTransformer only for input (ref [#179])
- Added support for controller inheritance (ref [#147])
- Update all dependencies and changed it to use npm auto-update patches and minor versions (ex.: "class-validator":
  "^0.12.2", instead of "class-validator": "0.12.2" (ref [#550])
- Updated project tooling (ref [##618])

### Fixes

- Input-validation bypass vulnerability (ref [#518])
- Fixed issue that would cause multiple route executions per request (ref [#568])
- Fixed export of SessionParam at index (ref [#526])
- Through [#536], it should now prevent conflicts in routes names (ref [#547])
- Through [#568], it should now prevent a single request triggering multiple route executions that would cause Error
  [ERR_HTTP_HEADERS_SENT]: Cannot set headers after they are sent to the client issue. (ref [#491])
- Fixed order of global interceptors (ref [#543])
- Fixed incorrect handling of rejected promises from Middleware.use() (ref [#438])
- Through [#329], it should fix performance issue with big json result (ref [#226])
- Through [#329], it should fix problem with mongoose model serialization (ref [#149])
- Local ValidationOptions are not overwriting global defaults (ref [#618])

### Documentation

- Added TypeDI service decorator to example in README (ref [#643])
- Translate document to Chinese (ref [#574])
- Fix typo in README (ref [#571])
- Add another example for using the response directly (ref [#546])

## 0.8.0 [BREAKING CHANGES]

- [class-transformer](https://github.com/typestack/class-transformer) and
  [class-validator](https://github.com/typestack/class-validator) are now peer dependencies.

### Features

- extract generic `@Session()` deocorator into `@SessionParam()` and `@Session()` (ref [#335][#348][#407])
- restore/introduce `@QueryParams()` and `@Params()` missing decorators options (ref [#289][#289])
- normalize param object properties (for "queries", "headers", "params" and "cookies"), with this change you can easily
  validate query/path params using `class-validator` (ref [#289][#289])
- improved params normalization, converting to primitive types is now more strict and can throw ParamNormalizationError
  (e.g. when number is expected but an invalid string (NaN) has been received) (ref [#289][#289])

## 0.7.7

### Features

- feat(ErrorHandling): add support for custom toJSON method in errors (ref [#325][#325])

### Fixes

- fixed inconsistent roles parameter in authorizationChecker (ref [#308][#308])

## 0.7.6

### Fixes

- fixed bugs with undefined result code behaviour

## 0.7.5

### Fixes

- fixed bugs with undefined result code behaviour

## 0.7.4

### Fixes

- fixed bugs with undefined result code behaviour

## 0.7.3

### Features

- Support for returning Buffer and streams from action handler (controller's method) (ref [#285][#285])
- Custom driver support (ref [#276][#276])

### Fixes

- Directly calling response bug (ref [#286][#286])
- Missing parameter in @BodyParam error message (ref [#284][#284])
- Sync and async auth checker bug (ref (ref [#283][#283])
- Handling different content-type responses in JsonController (ref [#277][#277])

## 0.7.2

### Fixes

- Using `@Authorization` decorator with Koa caused 404 responses (ref [#240][#240])
- Allow throwing custom errors in `authorizationChecker` (ref [#233][#233])
- check auth permissions before accepting files for upload (ref [#251][#251])

## 0.7.0 [BREAKING CHANGES]

- some routing-controllers options has been changed and renamed
- returned validation error value signature has changed
- controllers and middlewares now can be specified in routing-controllers options
- `MiddlewareInterface` was removed and instead `ExpressMiddlewareInterface` or `KoaMiddlewareInterface` should be used
- `ErrorMiddlewareInterface` was renamed to `ExpressErrorMiddlewareInterface`
- per-controller and per-action middlewares used in `@UseBefore` and `@UseAfter` now should not be marked with
  `@Middleware` decorator
- `@MiddlewareGlobalBefore()` and `@MiddlewareGlobalAfter()` were removed and instead new signatures should be used:
  `@Middleware({ type: "before" })` and `@Middleware({ type: "after" })`
- named some decorator parameter names
- added few new decorators to get all parameters like `@QueryParams`, `@Params`, `@HeaderParams` etc.
- added `@Authorized` and `@CurrentUser` decorators
- added new `@Ctx` decorator to use context with koa
- `@NullResultCode` has been renamed to `@OnNull`, now supports error classes
- `@UndefinedResultCode` has been renamed to `@OnUndefined`, now supports error classes
- `@EmptyResultCode` has been removed. Use `@OnUndefined` decorator instead and return concrete types in your
  controllers.
- added ability to create custom decorators
- enabled validation by default
- multiple bug fixes
- codebase refactoring
- removed `JsonResponse` and `TextResponse` decorators

## 0.6.10

### Features

- added integration with `class-transform-validator` for deserialization and auto validation request parameters

## 0.6.2

### Features

- made interceptors to support promises

## 0.6.1

### Features

- added interceptors support

## 0.6.0 [BREAKING CHANGES]

### Features

- middleware and error handlers support
- everything packed into "routing-controllers" main export
- added few more new decorators

### Fixes

- fixed multiple issues with param decorators
- fixed multiple bugs
- refactored core

### Removals

- removed `parseJson` from `@Body` decorator
- removed `ActionOptions`
- removed `responseType` from action options and added `@JsonResponse` and `@TextResponse` decorators

## 0.5.0

- renamed package from `controllers.ts` to `routing-controllers`
- added integration with `constructor-utils` for serialization and deserialization

[#325]: https://github.com/pleerock/routing-controllers/pull/325
[#308]: https://github.com/pleerock/routing-controllers/pull/308
[#286]: https://github.com/pleerock/routing-controllers/pull/286
[#285]: https://github.com/pleerock/routing-controllers/pull/285
[#284]: https://github.com/pleerock/routing-controllers/pull/284
[#283]: https://github.com/pleerock/routing-controllers/pull/283
[#277]: https://github.com/pleerock/routing-controllers/pull/277
[#276]: https://github.com/pleerock/routing-controllers/pull/276
[#251]: https://github.com/pleerock/routing-controllers/pull/251
[#240]: https://github.com/pleerock/routing-controllers/pull/240
[#233]: https://github.com/pleerock/routing-controllers/pull/233
[unreleased]: https://github.com/kKen94/routing-controllers/commits/develop
[v1.0.1]: https://github.com/kKen94/routing-controllers/releases/tag/v1.0.1
[v1.0.0]: https://github.com/kKen94/routing-controllers/releases/tag/v1.0.0
[migration-guide]: https://github.com/kKen94/routing-controllers/blob/main/MIGRATION.md
[class-transformer-changelog]: https://github.com/kKen94/class-transformer/blob/main/CHANGELOG.md
[class-validator-changelog]: https://github.com/kKen94/class-validator/blob/main/CHANGELOG.md
[keep-a-changelog]: https://keepachangelog.com/en/1.1.0/
[semver]: https://semver.org/spec/v2.0.0.html
