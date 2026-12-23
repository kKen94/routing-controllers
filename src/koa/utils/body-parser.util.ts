import { type IncomingHttpHeaders, METHODS } from 'node:http';
import { bodyParser } from '@koa/bodyparser';
import type { Context } from 'koa';
import type { ActionMetadata } from '../../metadata/action-metadata.js';
import type { KoaBodyParserOptions } from '../interfaces/koa-server-options.interface.js';

/**
 * The methods whose requests the body parser reads: all those of Node.js, such as REPORT, SEARCH or PROPFIND, which
 * `@Method()` and `@All()` take. @koa/bodyparser reads only POST, PUT and PATCH by default; like Express, and like
 * koa-bodyparser before it, the driver reads the body of any request to an action that uses it.
 */
const PARSED_METHODS: string[] = [...METHODS];

/**
 * The body types of a JSON action: a form, which any page can post to the server with the cookies of its user, is
 * parsed only when the options of `@Body()` enable it, with `enableTypes: ['json', 'form']`.
 */
const JSON_ONLY: KoaBodyParserOptions = { enableTypes: ['json'] };

/**
 * The media type of bytes, under which the parser reads the raw bodies of every type.
 */
const BYTES = 'application/octet-stream';

/**
 * Reads the body of a request, which it leaves on `context.request.body`.
 */
type ReadBody = (context: Context) => Promise<void>;

/**
 * The request of Koa, where @koa/bodyparser leaves what it parsed and the text that it parsed it from.
 */
interface ParsedRequest {
  body?: unknown;
  rawBody?: string | undefined;
}

/**
 * The request of Node.js, where a platform that read the body, such as Cloud Functions, leaves what it parsed and the
 * bytes, and where the driver keeps the bytes for `@RawBody()`.
 */
interface NodeRequest {
  readonly headers: IncomingHttpHeaders;
  readonly readableEnded: boolean;
  body?: unknown;
  rawBody?: unknown;
}

/**
 * The body parser of an action, with the options of the server, then those of the body decorators of the action. A JSON
 * action parses JSON only, as on Express, unless its own options enable other types, and the others JSON and forms, as
 * @koa/bodyparser does by default. An action that reads only the raw body parses nothing: it reads the bytes of any
 * media type, up to the limit of JSON bodies.
 */
export function bodyParserOf(action: ActionMetadata, serverOptions: KoaBodyParserOptions): ReadBody {
  const options: KoaBodyParserOptions = {
    parsedMethods: PARSED_METHODS,
    ...serverOptions,
    ...(action.isJsonAction ? JSON_ONLY : undefined),
    ...action.bodyExtraOptions,
  };
  const read = action.isBodyParsed ? parsedReader(options) : bytesReader(options);
  return async context => {
    const { req, request }: { req: NodeRequest; request: ParsedRequest } = context;
    // A body that something read before the action, such as a parser of the application, is taken as it left it: the
    // parser would answer the request with a 499.
    if (req.readableEnded) request.body ??= req.body;
    else await read(context);
    if (action.isRawBodyUsed) keepBytes(context, 'utf8');
  };
}

/**
 * Reads and parses the bodies of the media types that the options enable.
 */
function parsedReader(options: KoaBodyParserOptions): ReadBody {
  const parse = bodyParser(options);
  return context => parse(context, () => Promise.resolve());
}

/**
 * Reads the bytes of a body, whatever its media type, as the body of the request. The parser reads only text: latin1
 * holds every byte, each as one character.
 */
function bytesReader({ jsonLimit, onError }: KoaBodyParserOptions): ReadBody {
  const read = parsedReader({
    parsedMethods: PARSED_METHODS,
    enableTypes: ['text'],
    extendTypes: { text: [BYTES] },
    encoding: 'latin1',
    textLimit: jsonLimit,
    onError,
  });
  return async context => {
    const { req, request }: { req: NodeRequest; request: ParsedRequest } = context;
    const contentType = req.headers['content-type'];
    // The parser finds no type that it reads in a missing or malformed header, and it skips a body behind another
    // parser, which leaves {} for the types that it does not take.
    req.headers['content-type'] = BYTES;
    request.body = undefined;
    request.rawBody = undefined;
    try {
      await read(context);
    } finally {
      if (contentType === undefined) delete req.headers['content-type'];
      else req.headers['content-type'] = contentType;
    }
    keepBytes(context, 'latin1');
    request.body = req.rawBody;
    // The latin1 text served only to read the bytes.
    request.rawBody = undefined;
  };
}

/**
 * Keeps the bytes of the text that a parser read on the request of Node.js, as `rawBody`, where Express has them,
 * unless something that read the body before left them there.
 */
function keepBytes(context: Context, encoding: 'latin1' | 'utf8'): void {
  const { req, request }: { req: NodeRequest; request: ParsedRequest } = context;
  if (request.rawBody !== undefined) req.rawBody ??= Buffer.from(request.rawBody, encoding);
}
