import type { ActionMetadataArgs } from '../interfaces/metadata-args/action-metadata-args.interface.js';
import type { ControllerMetadataArgs } from '../interfaces/metadata-args/controller-metadata-args.interface.js';
import type { InterceptorMetadataArgs } from '../interfaces/metadata-args/interceptor-metadata-args.interface.js';
import type { MiddlewareMetadataArgs } from '../interfaces/metadata-args/middleware-metadata-args.interface.js';
import type { OpenApiMetadataArgs } from '../interfaces/metadata-args/open-api-metadata-args.interface.js';
import type { ParamMetadataArgs } from '../interfaces/metadata-args/param-metadata-args.interface.js';
import type { ResponseHandlerMetadataArgs } from '../interfaces/metadata-args/response-handler-metadata-args.interface.js';
import type { RoutePrefixMetadataArgs } from '../interfaces/metadata-args/route-prefix-metadata-args.interface.js';
import type { UseInterceptorMetadataArgs } from '../interfaces/metadata-args/use-interceptor-metadata-args.interface.js';
import type { UseMetadataArgs } from '../interfaces/metadata-args/use-metadata-args.interface.js';
import { getGlobalSlot } from '../utils/global-slot.util.js';

/**
 * The metadata of the decorators that every copy of routing-controllers 2.x loaded in one process shares, such as its
 * ESM and its CommonJS build: plain data under `Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2')` of
 * the global object. Each copy reads and changes it with code of its own, its `MetadataArgsStorage`, so that a copy
 * never calls a method that the copy that created the data lacks. The first copy to load creates it, and the others
 * use it, whatever their release.
 *
 * Within 2.x the shape only gains fields, and a copy that finds the data without a field it needs adds it: the copies
 * that do not know the field leave it alone. Changing or removing a field takes a new major version and a new key, and
 * so does a field that the older copies must not miss, as they would serve other routes without it.
 */
export interface SharedMetadataArgs {
  /** The version of this shape: 2 in every 2.x release. */
  readonly version: 2;
  /** What `@Controller()` and `@JsonController()` declared, in the order the decorators ran. */
  readonly controllers: ControllerMetadataArgs[];
  /** What `@RoutePrefix()` declared. */
  readonly routePrefixes: RoutePrefixMetadataArgs[];
  /** What `@Middleware()` declared. */
  readonly middlewares: MiddlewareMetadataArgs[];
  /** What `@Interceptor()` declared. */
  readonly interceptors: InterceptorMetadataArgs[];
  /** What `@UseBefore()` and `@UseAfter()` declared. */
  readonly uses: UseMetadataArgs[];
  /** What `@UseInterceptor()` declared. */
  readonly useInterceptors: UseInterceptorMetadataArgs[];
  /** What the decorators of the HTTP methods, such as `@Get()`, declared. */
  readonly actions: ActionMetadataArgs[];
  /** What the parameter decorators declared. */
  readonly params: ParamMetadataArgs[];
  /** What the decorators of the responses, such as `@HttpCode()` and `@Authorized()`, declared. */
  readonly responseHandlers: ResponseHandlerMetadataArgs[];
  /** What `@OpenAPI()` and `@ResponseSchema()` declared, in the order the decorators ran. */
  readonly openApis: OpenApiMetadataArgs[];
}

/**
 * The key of the shared data on the global object. It is this fork's own, so that the original routing-controllers,
 * loaded next to it, keeps its metadata apart, and the `.v2` names the shape of the data, which every 2.x release
 * keeps.
 */
const SHARED_DATA_KEY = Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2');

/** The fields of the shared data that hold the metadata, each an array. */
const ARRAY_FIELDS = [
  'controllers',
  'routePrefixes',
  'middlewares',
  'interceptors',
  'uses',
  'useInterceptors',
  'actions',
  'params',
  'responseHandlers',
  'openApis',
] as const satisfies readonly (keyof SharedMetadataArgs)[];

/**
 * Tells shared data in the shape of version 2, which every 2.x release reads. Data of another shape, such as the data
 * of another major version, is left as it is.
 */
function isSharedMetadataArgs(value: unknown): value is SharedMetadataArgs {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'version') === 2 &&
    ARRAY_FIELDS.every(field => Array.isArray(Reflect.get(value, field)))
  );
}

function createSharedMetadataArgs(): SharedMetadataArgs {
  return {
    version: 2,
    controllers: [],
    routePrefixes: [],
    middlewares: [],
    interceptors: [],
    uses: [],
    useInterceptors: [],
    actions: [],
    params: [],
    responseHandlers: [],
    openApis: [],
  };
}

/** The data this copy read last. */
let last: SharedMetadataArgs | undefined;

/**
 * The metadata that every copy of this major version shares. The global object is read at each call, so that a copy
 * always works on the data that the others see.
 */
export function getSharedMetadataArgs(): SharedMetadataArgs {
  // The global object usually holds the data this copy read last, which then needs no checks.
  if (last === undefined || Reflect.get(globalThis, SHARED_DATA_KEY) !== last) {
    last = getGlobalSlot(
      SHARED_DATA_KEY,
      value => (isSharedMetadataArgs(value) ? value : undefined),
      createSharedMetadataArgs,
    );
  }
  return last;
}
