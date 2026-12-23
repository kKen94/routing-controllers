import type { ActionMetadata } from '../metadata/action-metadata.js';

/**
 * The media type of server-sent events.
 */
export const EVENT_STREAM = 'text/event-stream';

/**
 * The media type of a Content-Type without its parameters, in lowercase: `text/csv` for `Text/CSV; charset=utf-8`.
 */
export function bareMediaType(contentType: string): string {
  return contentType.replace(/;.*$/s, '').trim().toLowerCase();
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
