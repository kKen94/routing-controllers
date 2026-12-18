import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ResponseHandlerMetadataArgs } from '../interfaces/metadata-args/response-handler-metadata-args.interface.js';
import type { ResponseHandlerType } from '../interfaces/response-handler-type.type.js';

/**
 * Response handler metadata.
 */
export class ResponseHandlerMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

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
  value: unknown;

  /**
   * Secondary property value. Can be header value for example.
   */
  secondaryValue: unknown;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(args: ResponseHandlerMetadataArgs) {
    this.target = args.target;
    this.method = args.method;
    this.type = args.type;
    this.value = args.value;
    this.secondaryValue = args.secondaryValue;
  }
}
