# Setup

What to install for Express, for Koa and for each feature, and the settings that the compilers need. To move from
another version, see the [migration guide](../MIGRATION.md).

## Installation

For Express 5:

```bash
npm install @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator reflect-metadata express
npm install --save-dev typescript @types/express @types/node
```

For Koa 3:

```bash
npm install @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator reflect-metadata koa @koa/router @koa/bodyparser
npm install --save-dev typescript @types/koa @types/node
```

Some features need another module, which you import and give to the [options](server.md#options) of the server:

| Feature                                                   | Express                              | Koa                                      |
| --------------------------------------------------------- | ------------------------------------ | ---------------------------------------- |
| [Uploads](parameters.md#uploads)                          | `multer`, with `@types/multer`       | `@koa/multer`, with `@types/koa__multer` |
| [CORS](server.md#cors)                                    | `cors`, with `@types/cors`           | `@koa/cors`, with `@types/koa__cors`     |
| [Sessions](parameters.md#sessions-and-state)              | `express-session`, with its `@types` | `koa-session`                            |
| [Templates](responses.md#headers-redirects-and-templates) | a view engine set with `app.set()`   | a renderer such as `@koa/ejs`            |

npm installs none of them by itself. The modules that this package works with are optional peer dependencies, which set
their versions: npm stops with `ERESOLVE` for Express 4, Koa 2 or `@types/express` 4.

The three `@kken94` packages go together: version 2 of this one needs version 2 of the other two, so install or upgrade
them in one command. Your classes must import their decorators from `@kken94/class-validator` and
`@kken94/class-transformer`. The original `class-validator` keeps its rules in a place that this package does not read:
a class with its decorators has no rules here, and the server stops when it starts.

## Requirements

- Node.js 22.12 or later. The code targets ES2022.
- TypeScript 5.6 or later, for the type declarations, with the decorator settings below.
- Express 5, or Koa 3 with @koa/router 15 or 16 and @koa/bodyparser 6.
- @kken94/class-transformer 2 and @kken94/class-validator 2. An application has one major version of each of the three
  packages: they read what the decorators declared for a class, and refuse a class that another major version decorated,
  with an error that names it.

Each peer range starts above the known security advisories of its package: @koa/router 15.7.2, koa 3.3.1 and multer
2.5.0 are the releases that fix the latest ones. npm installs the dependencies of the framework with it, so keep them
patched too: Express 5.1 accepts body-parser from 2.2, and the latest advisory of body-parser is fixed in 2.4.0 (October
2026). `npm audit` in your application lists what needs an update.

The package has an ESM build for `import` and a CommonJS build for `require`. Both keep the metadata of the decorators
and the container in one place on `globalThis`, as plain data that each build reads with code of its own, and they share
the identity of the error classes, so an application that loads both builds still has one library: a controller
decorated through one build is served by the other, and `instanceof` recognizes the errors of either build. Two installs
of 2.x share them in the same way: see [Metadata](extending.md#metadata).

## Decorators and reflect-metadata

The decorators are those of TypeScript's `experimentalDecorators`. The types that `emitDecoratorMetadata` records tell
routing-controllers the type of each parameter. Set both in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

The recorded types are read through reflect-metadata. Make it the first import of the file that starts your application,
before any module that declares a controller:

```typescript
import 'reflect-metadata';
```

or load it before the application with `node --import reflect-metadata`. routing-controllers never imports it itself.

When it is missing, or loaded after the controllers, the types are unknown, and the server stops at startup, as the
[OpenAPI generator](openapi.md) does, with an error that names each parameter concerned and the fix:

```text
ParamConfigurationError: 1 parameter of the controllers cannot be handled:
- PostController.list, parameter 0 (@QueryParam('page')): reflect-metadata is not loaded, so the type of the parameter is unknown: install it and make `import 'reflect-metadata'` the first import of the entry file, or give the decorator `{ type }`.
```

The same happens with a compiler that does not emit decorator metadata: enable it, or give each such parameter its
[type](parameters.md#the-type-option). A decorator applied as a standard decorator, without `experimentalDecorators`,
throws a `TypeError` that names the setting.

The classes that `@QueryParams()`, `@HeaderParams()`, `@CookieParams()` and `@Params()` read need the recorded types of
their properties too, since the strings of the request are converted to them. A module of such a class evaluated before
reflect-metadata, while the controllers come after it, records no type for its properties. When the class has rules of
class-validator, the server then stops at startup and names the class. The `type` option of the parameter names the
class, and cannot give the types of its properties.

## Compilers and runtimes

Node.js does not run decorators: a compiler turns them into JavaScript that it runs. Each one has its settings:

| Compiler                      | What it needs                                                                                    | Records the types |
| ----------------------------- | ------------------------------------------------------------------------------------------------ | ----------------- |
| `tsc`, and Jest with ts-jest  | the two settings of `tsconfig.json` above                                                        | yes               |
| Vite 8 and Vitest 5           | the same                                                                                         | yes               |
| swc                           | `decorators: true` in `jsc.parser`, `legacyDecorator` and `decoratorMetadata` in `jsc.transform` | yes               |
| esbuild and tsx               | `experimentalDecorators` in `tsconfig.json`                                                      | no                |
| the type stripping of Node.js | it never runs decorators                                                                         | no                |

With esbuild and tsx, give each parameter its [`type`](parameters.md#the-type-option), as the error at startup asks. The
properties of the classes of `@QueryParams()` and the like then receive the strings of the request unconverted.

Vitest keeps the code that it compiled, and does not see that `tsconfig.json` changed: run `vitest --clearCache` after
you change these settings. Tried with TypeScript 6.0 and 7.1, swc 1.16, esbuild 0.28, tsx 4.23, Vite 8.4 and Vitest 5.1.

The decorators of this package need `experimentalDecorators`, and throw a `TypeError` that says so without it: standard
decorators, the ones that TypeScript compiles by default, have none for parameters.

The file that `tsc --init` writes sets `"types": []`, which hides the types of Node.js, such as `Buffer`: write
`"types": ["node"]`. It also sets `verbatimModuleSyntax`, which needs `"type": "module"` in `package.json`.

## Entry points

| Import                                | What it holds                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `@kken94/routing-controllers`         | The decorators, the errors, `useContainer`, and what a [driver](extending.md) needs       |
| `@kken94/routing-controllers/express` | `createExpressServer`, `useExpressServer`, `createExpressRouter` and the rest for Express |
| `@kken94/routing-controllers/koa`     | `createKoaServer`, `useKoaServer`, `KoaDriver` and `KoaMiddlewareInterface`               |
| `@kken94/routing-controllers/openapi` | `routingControllersToSpec`, `@OpenAPI` and `@ResponseSchema`                              |

The Express entry also has `ExpressDriver`, `notFoundHandler`, `getResponseBody` and the interfaces of the middlewares.
The root entry and the OpenAPI entry load no framework, and each driver entry loads its own only, so an Express
application never loads Koa.
