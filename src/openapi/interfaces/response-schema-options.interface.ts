/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

/**
 * Options of `@ResponseSchema()`.
 */
export interface ResponseSchemaOptions {
  /**
   * The status of the response: a code such as 201, a range such as '4XX', or 'default'. The status of the action
   * by default, from `@HttpCode()`, else 200.
   */
  statusCode?: number | string;

  /**
   * The media type of the response. The one of the action by default: the type of `@ContentType()`, else
   * 'application/json' for a `@JsonController()` and 'text/html; charset=utf-8' for a `@Controller()`.
   */
  contentType?: string;

  /**
   * The description of the response. The reason phrase of the status by default, such as 'OK' or 'Created'.
   */
  description?: string;

  /**
   * Whether the response is an array of the type.
   */
  isArray?: boolean;
}
