// Loads the package through its own exports, as the import and the require of a user do, and checks that the ESM and
// CommonJS builds work as one library: an application can load both, for example an ESM application whose framework
// is CommonJS. Each entry loads only the modules it is for, each driver serves a request from either build, and the
// openapi entry of either build describes the controllers that either build decorated. Then packs the tarball that the
// release publishes (pack.mjs), checks its files and its size against the budget below, and runs Are the Types Wrong on
// it. A project then installs the tarball, as an application does, with the allowScripts of npm: the manifest it gets
// has no install scripts.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esm from '@kken94/routing-controllers';
import * as esmExpress from '@kken94/routing-controllers/express';
import * as esmKoa from '@kken94/routing-controllers/koa';
import * as esmOpenApi from '@kken94/routing-controllers/openapi';
import { INSTALL_SCRIPTS, installTarball, pack } from './pack.mjs';

// The size budget, in bytes. A change that makes the package bigger than this fails the check, so that the growth is
// a decision rather than a surprise: raise the number in the change that needs it, and say why in its pull request.
const BUDGET = {
  // The tarball that npm publish uploads. The package runs on servers only: no browser bundle to measure. @RawBody(),
  // @RoutePrefix(), getResponseBody(), the body of the custom decorators and the priorities of @UseInterceptor(), with
  // their sections of the README, raised it from 238594 to 251712 bytes; the async iterables and the server-sent
  // events, with theirs, to 263057; the names and the values of the client, the context, the discriminators, the lists
  // of one and the checks of the classes, with theirs, to 283587 (23 December 2026).
  tarball: 287_000,
};

const root = fileURLToPath(new URL('..', import.meta.url));
/** @type {{ exports: Record<string, unknown> }} */
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// The entries of `exports`, which the checks below list one by one: an entry added to package.json fails the check
// until they cover it.
const exported = Object.keys(manifest.exports)
  .filter(entry => entry !== './package.json')
  .join(', ');
const require = createRequire(import.meta.url);
// The CommonJS build has the API of the ESM build, which the checks below verify.
/** @type {typeof esm} */
const cjs = require('@kken94/routing-controllers');
/** @type {typeof esmExpress} */
const cjsExpress = require('@kken94/routing-controllers/express');
/** @type {typeof esmKoa} */
const cjsKoa = require('@kken94/routing-controllers/koa');
/** @type {typeof esmOpenApi} */
const cjsOpenApi = require('@kken94/routing-controllers/openapi');

/**
 * Fails the check when a condition does not hold.
 *
 * @param {unknown} condition - What must hold.
 * @param {string} message - What went wrong, for the error.
 * @returns {asserts condition}
 */
function check(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Reads the descriptor of a method, which a method decorator takes.
 *
 * @param {object} prototype - The prototype of a class.
 * @param {string} name - The name of the method.
 * @returns {PropertyDescriptor} The descriptor.
 */
function methodDescriptor(prototype, name) {
  const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
  check(descriptor, `The class has no method ${name}.`);
  return descriptor;
}

/** @param {object} module - The namespace of one entry of one build. */
const names = module =>
  Object.keys(module)
    .filter(name => name !== 'default' && name !== 'module.exports')
    .sort()
    .join(', ');

/** @type {[string, object, object][]} */
const entries = [
  ['.', esm, cjs],
  ['./express', esmExpress, cjsExpress],
  ['./koa', esmKoa, cjsKoa],
  ['./openapi', esmOpenApi, cjsOpenApi],
];
check(
  entries.map(([entry]) => entry).join(', ') === exported,
  `The checks list the entries ${entries.map(([entry]) => entry).join(', ')}; package.json exports ${exported}.`,
);
for (const [entry, esmModule, cjsModule] of entries) {
  check(
    names(esmModule) === names(cjsModule),
    `The builds export different names from ${entry === '.' ? 'the root entry' : entry}.\n` +
      `ESM: ${names(esmModule)}\nCommonJS: ${names(cjsModule)}`,
  );
}
check(
  names(esmExpress) ===
    'ExpressDriver, createExpressRouter, createExpressServer, getResponseBody, notFoundHandler, useExpressServer',
  `./express exports ${names(esmExpress)}.`,
);
check(names(esmKoa) === 'KoaDriver, createKoaServer, useKoaServer', `./koa exports ${names(esmKoa)}.`);
check(
  names(esmOpenApi) === 'OpenAPI, ResponseSchema, routingControllersToSpec',
  `./openapi exports ${names(esmOpenApi)}.`,
);
for (const name of [...Object.keys(esmExpress), ...Object.keys(esmKoa), ...Object.keys(esmOpenApi)]) {
  check(!(name in esm), `The root entry exports ${name}, which belongs to another entry.`);
}

// The frameworks and their middleware are optional peers: only the users of a driver install them. path-to-regexp,
// which the frameworks bring too, and the JSON Schema entry of class-validator are for the openapi entry. The root
// entry must load none of them, each driver entry neither the modules of the other driver, nor those the application
// passes in its options (multer, cors), nor the JSON Schema entry, and the openapi entry no framework. No entry loads
// reflect-metadata, which the application loads before its controllers. A process of its own for each entry makes any
// attempt to resolve them fail.
const jsonSchema = '@kken94/class-validator/json-schema';
/** @type {[string, string][]} */
const optionalModules = [
  [
    '@kken94/routing-controllers',
    `express|express-session|body-parser|multer|cors|koa|koa-[^/]+|@koa/[^/]+|path-to-regexp|${jsonSchema}|reflect-metadata`,
  ],
  [
    '@kken94/routing-controllers/express',
    `express-session|multer|cors|koa|koa-[^/]+|@koa/[^/]+|${jsonSchema}|reflect-metadata`,
  ],
  [
    '@kken94/routing-controllers/koa',
    `express|express-session|body-parser|multer|cors|koa-session|@koa/multer|@koa/cors|${jsonSchema}|reflect-metadata`,
  ],
  [
    '@kken94/routing-controllers/openapi',
    'express|express-session|body-parser|multer|cors|koa|koa-[^/]+|@koa/[^/]+|reflect-metadata',
  ],
];
check(
  optionalModules.map(([specifier]) => `.${specifier.slice('@kken94/routing-controllers'.length)}`).join(', ') ===
    exported,
  `The optional modules are listed for ${optionalModules.map(([specifier]) => specifier).join(', ')}; ` +
    `package.json exports ${exported}.`,
);
for (const [entry, modules] of optionalModules) {
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
      import { createRequire, registerHooks } from 'node:module';
      const optional = new RegExp(${JSON.stringify(`^(${modules})(/|$)`)});
      registerHooks({
        resolve(specifier, context, nextResolve) {
          if (optional.test(specifier)) throw new Error(context.parentURL + ' loads ' + specifier + '.');
          return nextResolve(specifier, context);
        },
      });
      await import(${JSON.stringify(entry)});
      createRequire(import.meta.url)(${JSON.stringify(entry)});
      `,
    ],
    { cwd: root, stdio: 'inherit' },
  );
}

// Each driver of each build serves a controller decorated through either build, as when an ESM application uses a
// CommonJS framework.
/**
 * @type {[
 *   typeof esm,
 *   (options: import('@kken94/routing-controllers').RoutingControllersOptions) => {
 *     listen(port: number, host: string): import('node:http').Server;
 *   },
 *   string,
 * ][]}
 */
const servers = [
  [esm, esmExpress.createExpressServer, 'ESM decorators, ESM Express driver'],
  [esm, cjsExpress.createExpressServer, 'ESM decorators, CommonJS Express driver'],
  [cjs, esmKoa.createKoaServer, 'CommonJS decorators, ESM Koa driver'],
  [cjs, cjsKoa.createKoaServer, 'CommonJS decorators, CommonJS Koa driver'],
];
for (const [decorating, create, label] of servers) {
  class PingController {
    ping() {
      return { pong: label };
    }
  }
  decorating.Get('/ping')(PingController.prototype, 'ping', methodDescriptor(PingController.prototype, 'ping'));
  decorating.JsonController('/check')(PingController);
  // On the loopback address, called by address: a server on every interface can get a port that another program holds
  // on ::1, where localhost resolves first.
  const server = create({ controllers: [PingController] }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    const response = await fetch(`http://127.0.0.1:${port}/check/ping`);
    const body = /** @type {{ pong?: unknown }} */ (await response.json());
    check(response.status === 200 && body.pong === label, `${label}: the server answered ${response.status}.`);
  } finally {
    server.close();
  }
}

// The openapi entry of each build describes a controller that the other build decorated, with an @OpenAPI() of the
// other build too, as when an application and its documentation script load different builds.
/** @type {[typeof esm, typeof esmOpenApi, typeof esmOpenApi, string][]} */
const documentations = [
  [esm, esmOpenApi, cjsOpenApi, 'ESM decorators, CommonJS openapi entry'],
  [cjs, cjsOpenApi, esmOpenApi, 'CommonJS decorators, ESM openapi entry'],
];
for (const [decorating, decoratingOpenApi, documenting, label] of documentations) {
  class DocumentedController {
    find() {
      return {};
    }
  }
  const find = methodDescriptor(DocumentedController.prototype, 'find');
  decoratingOpenApi.OpenAPI({ summary: label })(DocumentedController.prototype, 'find', find);
  decorating.Get('/:id')(DocumentedController.prototype, 'find', find);
  decorating.JsonController('/documented')(DocumentedController);
  const document = documenting.routingControllersToSpec({ controllers: [DocumentedController] });
  const operation = document.paths?.['/documented/{id}']?.get;
  const parameter = /** @type {import('@kken94/routing-controllers/openapi').ParameterObject | undefined} */ (
    operation?.parameters?.[0]
  );
  check(
    document.openapi === '3.1.1' && operation?.summary === label && parameter?.in === 'path',
    `${label}: the document does not describe the controller.\n${JSON.stringify(document)}`,
  );
}

// The metadata of the decorators is plain data on the global object, which each build reads and changes through a
// storage of its own: the controllers that one build decorated above are those that the other serves.
const sharedMetadata = Reflect.get(globalThis, Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2'));
check(
  Object.getPrototypeOf(sharedMetadata) === Object.prototype &&
    sharedMetadata.version === 2 &&
    esm.getMetadataArgsStorage() !== cjs.getMetadataArgsStorage() &&
    esm.getMetadataArgsStorage().controllers === sharedMetadata.controllers &&
    cjs.getMetadataArgsStorage().controllers === sharedMetadata.controllers,
  'The ESM and CommonJS builds do not share the metadata of the decorators as plain data, each through a storage ' +
    'of its own.',
);

// A container set through one build creates the controllers of the other.
/** @type {[typeof esm, typeof esm, string][]} */
const directions = [
  [esm, cjs, 'ESM to CommonJS'],
  [cjs, esm, 'CommonJS to ESM'],
];
for (const [setting, serving, direction] of directions) {
  class Greeter {}
  /** @type {unknown[]} */
  const created = [];
  setting.useContainer({
    get: cls => {
      created.push(cls);
      return new cls();
    },
  });
  try {
    const controller = new serving.ControllerMetadata({ target: Greeter, type: 'json' });
    check(
      controller.getInstance({ request: {}, response: {} }) instanceof Greeter && created.includes(Greeter),
      `Container, ${direction}: the container set through one build was not used.`,
    );
  } finally {
    setting.useContainer(undefined);
  }
}

// Each build has its own error classes: instanceof must still recognize the errors of the other build, and of their
// subclasses, so that the server of one answers with the status of an error that the other made, and an application
// catches with the classes of one build what the other threw. Each class is listed with its arguments and its parent.
/** @type {[string, unknown[], string][]} */
const errorClasses = [
  ['HttpError', [418, 'teapot'], 'Error'],
  ['BadRequestError', [], 'HttpError'],
  ['ForbiddenError', [], 'HttpError'],
  ['InternalServerError', [], 'HttpError'],
  ['MethodNotAllowedError', [], 'HttpError'],
  ['NotAcceptableError', [], 'HttpError'],
  ['NotFoundError', [], 'HttpError'],
  ['PayloadTooLargeError', [], 'HttpError'],
  ['UnauthorizedError', [], 'HttpError'],
  ['UnprocessableEntityError', [], 'HttpError'],
  ['UnsupportedMediaTypeError', [], 'HttpError'],
  ['AccessDeniedError', [], 'ForbiddenError'],
  ['AuthorizationRequiredError', [], 'UnauthorizedError'],
  ['AuthorizationCheckerNotDefinedError', [], 'InternalServerError'],
  ['CurrentUserCheckerNotDefinedError', [], 'InternalServerError'],
  ['ParamNormalizationError', ['limit', 'number'], 'BadRequestError'],
  ['ParameterParseJsonError', ['filter'], 'BadRequestError'],
  ['ParamRequiredError', [{ type: 'query', name: 'q', index: 0 }], 'BadRequestError'],
  ['ParamValidationError', [{ type: 'body', index: 0 }, []], 'BadRequestError'],
  ['ParamConfigurationError', [[]], 'TypeError'],
];
/**
 * Reads an error class by its name.
 *
 * @param {object} scope - The root entry of a build, or the global object for the classes of JavaScript.
 * @param {string} name - The name of the class.
 * @returns {new (...args: unknown[]) => Error} The class.
 */
const errorClass = (scope, name) => Reflect.get(scope, name);
for (const [throwing, catching, direction] of directions) {
  for (const [name, args, parent] of errorClasses) {
    const error = new (errorClass(throwing, name))(...args);
    const Parent = errorClass(parent in catching ? catching : globalThis, parent);
    check(
      error instanceof errorClass(catching, name) && error instanceof Parent,
      `instanceof, ${direction}: ${name} and ${parent} do not recognize the ${name} of the other build.`,
    );
    check(error.name === name, `${name}, ${direction}: the error is named ${error.name}.`);
  }
  // A subclass of the application, of a class of the other build, passes for that class.
  class ApplicationError extends throwing.NotFoundError {}
  check(
    new ApplicationError() instanceof catching.NotFoundError,
    `instanceof, ${direction}: NotFoundError does not recognize a subclass of the NotFoundError of the other build.`,
  );
  check(
    !(new throwing.HttpError(418) instanceof catching.NotFoundError) &&
      !(new throwing.NotFoundError() instanceof catching.BadRequestError),
    `instanceof, ${direction}: an error of the other build passes for a class it does not extend.`,
  );
}

// The tarball goes into a folder that is removed at the end.
const folder = mkdtempSync(join(tmpdir(), 'routing-controllers-pack-'));
try {
  const packed = pack(folder);
  const tarball = join(folder, packed.filename);
  const files = packed.files.map(file => file.path);
  const unexpected = files.filter(path => /\.(spec|test)\.|\.map$/.test(path));
  if (unexpected.length > 0) throw new Error(`The tarball contains tests or source maps:\n${unexpected.join('\n')}`);
  check(packed.size <= BUDGET.tarball, `The tarball is ${packed.size} bytes, over its budget of ${BUDGET.tarball}.`);
  const installed = installTarball(tarball);
  const scripts = INSTALL_SCRIPTS.filter(script => installed.manifest.scripts?.[script] !== undefined);
  check(scripts.length === 0, `The packed manifest has the install scripts ${scripts.join(', ')}.`);
  for (const path of [
    'LICENSE',
    'dist/esm/index.js',
    'dist/esm/index.d.ts',
    'dist/cjs/index.js',
    'dist/cjs/index.d.ts',
    'dist/cjs/package.json',
    'dist/esm/express/index.js',
    'dist/esm/express/index.d.ts',
    'dist/cjs/express/index.js',
    'dist/cjs/express/index.d.ts',
    'dist/esm/koa/index.js',
    'dist/esm/koa/index.d.ts',
    'dist/cjs/koa/index.js',
    'dist/cjs/koa/index.d.ts',
    'dist/esm/openapi/index.js',
    'dist/esm/openapi/index.d.ts',
    'dist/cjs/openapi/index.js',
    'dist/cjs/openapi/index.d.ts',
  ]) {
    check(files.includes(path), `The tarball lacks ${path}.`);
  }
  // The openapi entry derives from routing-controllers-openapi, whose MIT notice LICENSE carries: each of its files
  // says so.
  const derived = files.filter(path => /^dist\/(esm|cjs)\/openapi\/.+\.js$/.test(path));
  check(derived.length > 2, 'The tarball lacks the files of the openapi entry.');
  for (const path of derived) {
    check(readFileSync(join(root, path), 'utf8').includes('see LICENSE'), `${path} lost its pointer to LICENSE.`);
  }
  check(
    readFileSync(join(root, 'LICENSE'), 'utf8').includes('Copyright (c) 2017 Aleksi Pekkala'),
    'LICENSE lacks the notice of routing-controllers-openapi.',
  );

  const attw = fileURLToPath(new URL('../node_modules/.bin/attw', import.meta.url));
  execFileSync(attw, [tarball], { stdio: 'inherit' });

  console.log(
    `Both builds export the same names from each entry, share their state, serve requests on both drivers and ` +
      `describe each other's controllers; ` +
      `the tarball has ${packed.files.length} files, ` +
      `${packed.size} bytes (budget ${BUDGET.tarball}).`,
  );
  console.log(
    installed.allowScripts
      ? 'A project installs it under --strict-allow-scripts: its manifest has no install scripts.'
      : 'A project installs it: its manifest has no install scripts. This npm has no allowScripts to check it with.',
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
