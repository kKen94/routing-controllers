import type { Context } from 'koa';
import type { ActionMetadata } from '../../metadata/action-metadata.js';

/**
 * Sets a result that is neither a redirect nor a page as the body, as Express sends it: a string or `null` from a JSON
 * action as JSON, binary data as bytes, and `undefined`, or `null` from another action, as an empty body. Koa would
 * send a string as text or HTML, and the reason phrase of the status for a body that is not set.
 */
export function setResultBody(context: Context, result: unknown, action: ActionMetadata): void {
  if (action.isJsonTyped && (typeof result === 'string' || result === null)) {
    context.body = JSON.stringify(result);
    context.type = 'json';
  } else if (result === undefined || result === null) {
    context.body = null;
  } else if (result instanceof Uint8Array && !Buffer.isBuffer(result)) {
    // a typed array other than a Buffer goes out as binary data
    context.body = Buffer.from(result);
  } else {
    context.body = result;
  }
}

/**
 * Sets the headers of `@Header()` and `@ContentType()` on the response.
 */
export function setActionHeaders(context: Context, action: ActionMetadata): void {
  for (const [name, value] of Object.entries(action.headers)) {
    if (name.toLowerCase() !== 'content-type') {
      context.set(name, value);
      continue;
    }
    // Koa's type setter adds the charset of text types, as Express does; a type it does not know is kept as written.
    context.type = value;
    if (context.type === '') context.set(name, value);
  }
}
