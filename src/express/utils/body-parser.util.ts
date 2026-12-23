import type { IncomingMessage, ServerResponse } from 'node:http';
import express, { type RequestHandler } from 'express';
import type { ActionMetadata } from '../../metadata/action-metadata.js';
import { JSON_MEDIA_TYPES } from '../../utils/body-media-types.util.js';
import type { ExpressBodyParserOptions } from '../interfaces/express-server-options.interface.js';

/**
 * The `verify` option of the parsers of Express, which receives the bytes of a body before they are parsed.
 */
type Verify = (request: IncomingMessage, response: ServerResponse, bytes: Buffer, encoding: string) => void;

/**
 * The body parser of an action, with the options of the server, then those of the body decorators of the action. A JSON
 * action parses JSON, in the media types that Koa takes too, and the others text. An action that reads only the raw
 * body parses nothing: it reads the bytes of any media type, with the options of JSON bodies, such as their limit.
 */
export function bodyParserOf(action: ActionMetadata, { json, text }: ExpressBodyParserOptions): RequestHandler {
  const parsesText = action.isBodyParsed && !action.isJsonAction;
  const options: { verify?: Verify } = { ...(parsesText ? text : json), ...action.bodyExtraOptions };
  if (action.isRawBodyUsed) options.verify = keepBytes(options.verify);
  // Typed as Express handlers: connect's type of the parsers wants its own subclass of IncomingMessage.
  if (!action.isBodyParsed) return express.raw({ ...options, type: () => true }) as RequestHandler;
  if (parsesText) return express.text(options) as RequestHandler;
  return express.json({ type: [...JSON_MEDIA_TYPES], ...options }) as RequestHandler;
}

/**
 * Keeps the bytes of a body on its request, as `rawBody`, then calls the `verify` option of the application.
 */
function keepBytes(verify: Verify | undefined): Verify {
  return (request, response, bytes, encoding) => {
    Object.assign(request, { rawBody: bytes });
    verify?.(request, response, bytes, encoding);
  };
}
