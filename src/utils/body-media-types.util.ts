/**
 * The media types of the JSON bodies that a JSON action takes, on both drivers: those that @koa/bodyparser parses as
 * JSON by default, which the Express driver gives express.json(), whose default is `application/json` alone.
 */
export const JSON_MEDIA_TYPES: readonly string[] = [
  'application/json',
  'application/json-patch+json',
  'application/vnd.api+json',
  'application/csp-report',
  'application/reports+json',
  'application/scim+json',
];
