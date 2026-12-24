import type { ActionMetadata } from '../metadata/action-metadata.js';

/**
 * The media type of server-sent events.
 */
export const EVENT_STREAM = 'text/event-stream';

/**
 * A parameter of a media type, such as the `charset=utf-8` after a `;`, whose value may be in double quotes: what
 * Express can write.
 */
const PARAMETER = /(?<=;[ \t]*)[\w!#$%&'*+.^`|~-]+=(?:[\w!#$%&'*+.^`|~-]+|"(?:[^"\\\t]|\\[^\t])*")/g;

/**
 * The media type of a Content-Type without its parameters, in lowercase: `text/csv` for `Text/CSV; charset=utf-8`.
 */
export function bareMediaType(contentType: string): string {
  return contentType.replace(/;.*$/s, '').trim().toLowerCase();
}

/**
 * A media type with the charset of UTF-8, in which both drivers write the body of an error, in place of any other
 * charset. What follows the type without being a parameter is left out: Express would fail on it. Undefined for a text
 * that is not a media type.
 */
export function utf8MediaType(contentType: string): string | undefined {
  const type = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?=[ \t]*(?:;|$))/.exec(contentType)?.[0];
  if (type === undefined) return undefined;
  const parameters = (contentType.match(PARAMETER) ?? []).filter(parameter => !/^charset=/i.test(parameter));
  return [type, ...parameters, 'charset=utf-8'].join('; ');
}

/**
 * Whether a media type is JSON: `application/json`, or one with the `+json` suffix such as `application/problem+json`.
 * So is `json`, the short name that both frameworks send as `application/json`.
 */
export function isJsonMediaType(contentType: string): boolean {
  const mediaType = bareMediaType(contentType);
  return mediaType === 'application/json' || mediaType === 'json' || mediaType.endsWith('+json');
}

/**
 * The media type that describes the successful responses of an action: the one that its decorators give, else the one
 * of its results by default, JSON or HTML.
 */
export function successMediaType(action: ActionMetadata): string {
  return action.contentType ?? (action.isJsonTyped ? 'application/json' : 'text/html; charset=utf-8');
}
