import type { AnyClass } from '../class-constructor.type.js';
import type { ResponseHandlerType } from '../response-handler-type.type.js';

/**
 * Storages information about registered response handlers.
 */
export interface ResponseHandlerMetadataArgs {
  /**
   * Class on which's method decorator is set.
   */
  target: AnyClass;

  /**
   * Method on which decorator is set.
   */
  method?: string;

  /**
   * Property type. See ResponsePropertyMetadataType for possible values.
   */
  type: ResponseHandlerType;

  /**
   * Property value. Can be status code, content-type, header name, template name, etc.
   */
  value?: unknown;

  /**
   * Secondary property value. Can be header value for example.
   */
  secondaryValue?: unknown;
}
