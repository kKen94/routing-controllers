# Decorators

Every decorator of the package, with what it takes. The guides that the text links show how to use them.

## Controllers

| Decorator                           | Description                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `@Controller(route?, options?)`     | A controller whose results are sent as the framework sends them.                              |
| `@JsonController(route?, options?)` | A controller that answers JSON.                                                               |
| `@RoutePrefix(prefix)`              | A path in front of the base route of a controller, or of the controllers that extend a class. |

The options of the controllers and of the route decorators are `transformRequest` and `transformResponse`.

## Actions

| Decorator                                                                  | Description                                                            |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Head` (`route?, options?`) | An action for one method.                                              |
| `@All(route?, options?)`                                                   | An action for every method.                                            |
| `@Method(method, route?, options?)`                                        | An action for any method, such as `'options'`.                         |
| `@HttpCode(code)`                                                          | The status of a successful response.                                   |
| `@OnNull(codeOrError)`, `@OnUndefined(codeOrError)`                        | The status, or the error to throw, for a `null` or `undefined` result. |
| `@ContentType(type)`                                                       | The Content-Type of a successful response, and the format of its body. |
| `@Header(name, value)`                                                     | A header of a successful response.                                     |
| `@Location(url)`                                                           | The Location header.                                                   |
| `@Redirect(url)`                                                           | A redirect, filled from the result.                                    |
| `@Render(template)`                                                        | A rendered template.                                                   |
| `@ResponseClassTransformOptions(options)`                                  | The options of `instanceToPlain` for the result.                       |

## Middlewares, interceptors and authorization

| Decorator                                         | Description                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `@Middleware({ type, priority? })`                | A global middleware, `'before'` or `'after'`.                                   |
| `@Interceptor({ priority? })`                     | A global interceptor, or the priority of one that `@UseInterceptor()` attaches. |
| `@UseBefore(...middlewares)`                      | Middlewares before an action, or the actions of a controller.                   |
| `@UseAfter(...middlewares)`                       | Middlewares after an action, or the actions of a controller.                    |
| `@UseInterceptor(...interceptors, { priority? })` | Interceptors of an action, or of the actions of a controller.                   |
| `@Authorized(roles?)`                             | Restricts an action, or a controller, to the authorized requests.               |

## Parameters

| Decorator                                                         | Value                                                                  |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `@Param(name, options?)`, `@Params(options?)`                     | A route parameter, or all of them.                                     |
| `@QueryParam(name, options?)`, `@QueryParams(options?)`           | A parameter of the query string, or all of them.                       |
| `@HeaderParam(name, options?)`, `@HeaderParams(options?)`         | A header of the request, or all of them.                               |
| `@CookieParam(name, options?)`, `@CookieParams(options?)`         | A cookie, or all of them.                                              |
| `@Body(options?)`, `@BodyParam(name, options?)`                   | The body of the request, or one of its properties.                     |
| `@RawBody(options?)`                                              | The bytes of the body, in a `Buffer`.                                  |
| `@UploadedFile(name, options?)`, `@UploadedFiles(name, options?)` | The file, or the files, of a multipart field.                          |
| `@Session(options?)`, `@SessionParam(name, options?)`             | The session, or one of its properties.                                 |
| `@State(name?, options?)`                                         | The `state` of Koa, or one of its properties.                          |
| `@CurrentUser({ required? })`                                     | The user that the `currentUserChecker` gives.                          |
| `@Req()`, `@Res()`, `@Ctx()`                                      | The request and the response of the framework, and the context of Koa. |

`createParamDecorator()` makes [one of your own](extending.md#custom-parameter-decorators).

| Option            | What it does                                                                          |
| ----------------- | ------------------------------------------------------------------------------------- |
| `required`        | Answers a 400 when the value is [missing](parameters.md#required-parameters).         |
| `type`, `isArray` | Say the [type](parameters.md#the-type-option) that TypeScript does not record.        |
| `parse`           | Reads a string as JSON.                                                               |
| `validate`        | `false`, `true` or the options of class-validator, for this parameter.                |
| `transform`       | The options of `plainToInstance`, for this parameter.                                 |
| `schema`          | A [Standard Schema](validation.md#standard-schema) validator, in place of a class.    |
| `options`         | Of the body decorators and the uploads: the options of the body parser, or of multer. |

`@UploadedFile()` and `@UploadedFiles()` take `required` and `options`, and `@RawBody()` too. The decorators of a whole
object, such as `@QueryParams()` and `@Session()`, take neither `isArray` nor `parse`, and `@SessionParam()` and
`@State()` take no `parse`.

## OpenAPI

From `@kken94/routing-controllers/openapi`:

| Decorator                         | Description                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `@OpenAPI(patch)`                 | Changes the operation of an action, or those of a controller: an object to merge, or a function. |
| `@ResponseSchema(type, options?)` | Describes a [response](openapi.md#response-schemas) with a class or the name of a schema.        |
