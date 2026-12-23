/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

// The objects of OpenAPI 3.1 that a document holds, typed here so that the entry needs no runtime dependency for
// them. The Schema Object is the JSON Schema 2020-12 of @kken94/class-validator/json-schema.
import type { JsonSchema } from '@kken94/class-validator/json-schema';

/**
 * The `x-` extensions that most OpenAPI objects accept.
 */
export type Extensions = Record<`x-${string}`, unknown>;

/**
 * A Schema Object: a JSON Schema 2020-12 schema, the dialect of OpenAPI 3.1.
 */
export type SchemaObject = JsonSchema;

/**
 * A Reference Object: a pointer to an object of the document, or of another document, that stands in its place.
 */
export interface ReferenceObject {
  /**
   * The URI of the object, such as '#/components/schemas/User'.
   */
  $ref: string;

  /**
   * A summary that replaces the summary of the object, when the object has one.
   */
  summary?: string;

  /**
   * A description that replaces the description of the object, when the object has one.
   */
  description?: string;
}

/**
 * An External Documentation Object: a link to documentation outside the document.
 */
export interface ExternalDocumentationObject extends Extensions {
  /**
   * The URL of the documentation.
   */
  url: string;

  /**
   * What the documentation is about.
   */
  description?: string;
}

/**
 * A Contact Object: who to contact about the API.
 */
export interface ContactObject extends Extensions {
  /**
   * The name of the person or the organization.
   */
  name?: string;

  /**
   * The URL of the contact information.
   */
  url?: string;

  /**
   * The email address of the person or the organization.
   */
  email?: string;
}

/**
 * A License Object: the license of the API.
 */
export interface LicenseObject extends Extensions {
  /**
   * The name of the license.
   */
  name: string;

  /**
   * The SPDX expression of the license, such as 'MIT', instead of a `url`.
   */
  identifier?: string;

  /**
   * The URL of the license, instead of an `identifier`.
   */
  url?: string;
}

/**
 * An Info Object: what the API is, and which version of it the document describes.
 */
export interface InfoObject extends Extensions {
  /**
   * The title of the API.
   */
  title: string;

  /**
   * The version of the document, such as '1.2.0': neither the version of OpenAPI nor that of the server.
   */
  version: string;

  /**
   * A short summary of the API.
   */
  summary?: string;

  /**
   * A description of the API.
   */
  description?: string;

  /**
   * The URL of the terms of service of the API.
   */
  termsOfService?: string;

  /**
   * Who to contact about the API.
   */
  contact?: ContactObject;

  /**
   * The license of the API.
   */
  license?: LicenseObject;
}

/**
 * A Server Variable Object: a variable of the URL of a server, such as `{port}`.
 */
export interface ServerVariableObject extends Extensions {
  /**
   * The value of the variable when the client gives no other.
   */
  default: string;

  /**
   * The values that the variable can take, when it takes a limited set: a list with at least one value.
   */
  enum?: string[];

  /**
   * What the variable is for.
   */
  description?: string;
}

/**
 * A Server Object: a server of the API.
 */
export interface ServerObject extends Extensions {
  /**
   * The URL of the server, such as 'https://api.example.com/v1', which may be relative to the document and hold
   * variables in braces, such as `{port}`.
   */
  url: string;

  /**
   * Which server this is, such as 'Production'.
   */
  description?: string;

  /**
   * The variables of the URL, by name.
   */
  variables?: Record<string, ServerVariableObject>;
}

/**
 * An Example Object: an example of a parameter, a header or a content.
 */
export interface ExampleObject extends Extensions {
  /**
   * A short summary of the example.
   */
  summary?: string;

  /**
   * A description of the example.
   */
  description?: string;

  /**
   * The example itself, instead of an `externalValue`.
   */
  value?: unknown;

  /**
   * The URL of an example that the document cannot hold, such as an image, instead of a `value`.
   */
  externalValue?: string;
}

/**
 * An Encoding Object: how a property of a multipart or a form body is encoded.
 */
export interface EncodingObject extends Extensions {
  /**
   * The media type of the property, such as 'image/png', or a list of them separated by commas.
   */
  contentType?: string;

  /**
   * The headers of the part of a multipart body, by name, but `Content-Type`, which `contentType` gives.
   */
  headers?: Record<string, HeaderObject | ReferenceObject>;

  /**
   * How the property of a form body is serialized, as the `style` of a query parameter.
   */
  style?: string;

  /**
   * Whether an array or an object of a form body gives a separate value for each of its items.
   */
  explode?: boolean;

  /**
   * Whether the reserved characters of RFC 3986, such as `/` and `?`, go into a form body as they are, rather than
   * percent-encoded.
   */
  allowReserved?: boolean;
}

/**
 * A Media Type Object: the content of a body, a parameter or a header in one media type.
 */
export interface MediaTypeObject extends Extensions {
  /**
   * The schema of the content.
   */
  schema?: SchemaObject;

  /**
   * An example of the content, instead of `examples`.
   */
  example?: unknown;

  /**
   * Examples of the content, by name, instead of an `example`.
   */
  examples?: Record<string, ExampleObject | ReferenceObject>;

  /**
   * How the properties of a multipart or a form body are encoded, by name of the property.
   */
  encoding?: Record<string, EncodingObject>;
}

/**
 * Where a parameter is: in the path, the query string, a header or a cookie.
 */
export type ParameterLocation = 'path' | 'query' | 'header' | 'cookie';

/**
 * A Parameter Object: a parameter of an operation, identified by its name and its location.
 */
export interface ParameterObject extends Extensions {
  /**
   * The name of the parameter, which is case-sensitive; that of a path parameter is the name of a template expression
   * of the path, such as `id` for `/users/{id}`.
   */
  name: string;

  /**
   * Where the parameter is.
   */
  in: ParameterLocation;

  /**
   * A description of the parameter.
   */
  description?: string;

  /**
   * Whether the request must have the parameter: always true for a path parameter.
   */
  required?: boolean;

  /**
   * Whether the parameter is deprecated, and its use to be avoided.
   */
  deprecated?: boolean;

  /**
   * Whether a query parameter can be sent with an empty value, such as `?debug=`. The specification advises against
   * it, and may remove it.
   */
  allowEmptyValue?: boolean;

  /**
   * How the value is serialized, such as 'form', the default of the query parameters and the cookies, or 'simple',
   * that of the path parameters and the headers.
   */
  style?: string;

  /**
   * Whether an array or an object gives a separate value for each of its items, such as `?id=1&id=2` for the array of
   * a query parameter.
   */
  explode?: boolean;

  /**
   * Whether the reserved characters of RFC 3986, such as `/` and `?`, go into a query parameter as they are, rather
   * than percent-encoded.
   */
  allowReserved?: boolean;

  /**
   * The schema of the value, instead of a `content`.
   */
  schema?: SchemaObject;

  /**
   * An example of the value, instead of `examples`.
   */
  example?: unknown;

  /**
   * Examples of the value, by name, instead of an `example`.
   */
  examples?: Record<string, ExampleObject | ReferenceObject>;

  /**
   * The value in one media type, for a value that is serialized as such, instead of a `schema`: a record with one
   * entry.
   */
  content?: Record<string, MediaTypeObject>;
}

/**
 * A Header Object: a header of a response or of the part of a multipart body, whose name is its key in the record
 * that holds it. It has the fields of a Parameter Object but `name` and `in`.
 */
export type HeaderObject = Omit<ParameterObject, 'name' | 'in'>;

/**
 * A Request Body Object: the body of the requests of an operation.
 */
export interface RequestBodyObject extends Extensions {
  /**
   * The content of the body, by media type, such as 'application/json', or range of media types, such as 'text/*'.
   */
  content: Record<string, MediaTypeObject>;

  /**
   * A description of the body.
   */
  description?: string;

  /**
   * Whether the request must have a body: false when not given.
   */
  required?: boolean;
}

/**
 * A Link Object: an operation that a response leads to, with the values of the response that it takes.
 */
export interface LinkObject extends Extensions {
  /**
   * The URI of the operation, instead of an `operationId`.
   */
  operationRef?: string;

  /**
   * The operationId of an operation of the document, instead of an `operationRef`.
   */
  operationId?: string;

  /**
   * The values of the parameters of the operation, by name, each a constant or a runtime expression, such as
   * '$response.body#/id'.
   */
  parameters?: Record<string, unknown>;

  /**
   * The body of the request to the operation, a constant or a runtime expression.
   */
  requestBody?: unknown;

  /**
   * A description of the link.
   */
  description?: string;

  /**
   * The server of the operation, instead of its own.
   */
  server?: ServerObject;
}

/**
 * A Response Object: a response of an operation.
 */
export interface ResponseObject extends Extensions {
  /**
   * A description of the response.
   */
  description: string;

  /**
   * The headers of the response, by name, but `Content-Type`, which the keys of `content` give.
   */
  headers?: Record<string, HeaderObject | ReferenceObject>;

  /**
   * The content of the body, by media type, such as 'application/json', or range of media types, such as 'text/*'.
   */
  content?: Record<string, MediaTypeObject>;

  /**
   * The operations that the response leads to, by name.
   */
  links?: Record<string, LinkObject | ReferenceObject>;
}

/**
 * The responses of an operation by status code, such as '200', by range, such as '4XX', or 'default'.
 */
export type ResponsesObject = Record<string, ResponseObject | ReferenceObject>;

/**
 * The requests of a callback by runtime expression, such as '{$request.body#/callbackUrl}'.
 */
export type CallbackObject = Record<string, PathItemObject | ReferenceObject>;

/**
 * The schemes of a security requirement, each with the scopes or roles it needs.
 */
export type SecurityRequirementObject = Record<string, string[]>;

/**
 * An Operation Object: an operation of the API, a method on a path.
 */
export interface OperationObject extends Extensions {
  /**
   * The tags of the operation, by which tools group the operations.
   */
  tags?: string[];

  /**
   * A short summary of what the operation does.
   */
  summary?: string;

  /**
   * A description of the operation.
   */
  description?: string;

  /**
   * Documentation of the operation outside the document.
   */
  externalDocs?: ExternalDocumentationObject;

  /**
   * The identifier of the operation, unique in the document.
   */
  operationId?: string;

  /**
   * The parameters of the operation, besides those of its path item, whose parameters of the same name and location
   * they replace.
   */
  parameters?: (ParameterObject | ReferenceObject)[];

  /**
   * The body of the requests.
   */
  requestBody?: RequestBodyObject | ReferenceObject;

  /**
   * The responses, by status code.
   */
  responses?: ResponsesObject;

  /**
   * The requests that the API may send back about the operation, by name.
   */
  callbacks?: Record<string, CallbackObject | ReferenceObject>;

  /**
   * Whether the operation is deprecated, and its use to be avoided.
   */
  deprecated?: boolean;

  /**
   * The security requirements of the operation, one of which a request meets, instead of those of the document: an
   * empty list takes the security away.
   */
  security?: SecurityRequirementObject[];

  /**
   * The servers of the operation, instead of those of its path item and of the document.
   */
  servers?: ServerObject[];
}

/**
 * The HTTP methods that a Path Item of OpenAPI 3.1 has an operation for.
 */
export type HttpMethod = 'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace';

/**
 * A Path Item Object: the operations of a path, by method.
 */
export interface PathItemObject extends Extensions {
  /**
   * The URI of a path item whose fields this one takes.
   */
  $ref?: string;

  /**
   * A short summary that applies to every operation of the path.
   */
  summary?: string;

  /**
   * A description that applies to every operation of the path.
   */
  description?: string;

  /**
   * The GET operation of the path.
   */
  get?: OperationObject;

  /**
   * The PUT operation of the path.
   */
  put?: OperationObject;

  /**
   * The POST operation of the path.
   */
  post?: OperationObject;

  /**
   * The DELETE operation of the path.
   */
  delete?: OperationObject;

  /**
   * The OPTIONS operation of the path.
   */
  options?: OperationObject;

  /**
   * The HEAD operation of the path.
   */
  head?: OperationObject;

  /**
   * The PATCH operation of the path.
   */
  patch?: OperationObject;

  /**
   * The TRACE operation of the path.
   */
  trace?: OperationObject;

  /**
   * The servers of the operations of the path, instead of those of the document.
   */
  servers?: ServerObject[];

  /**
   * The parameters of every operation of the path, which an operation replaces with a parameter of the same name and
   * location.
   */
  parameters?: (ParameterObject | ReferenceObject)[];
}

/**
 * A Tag Object: a tag of the operations, with its description.
 */
export interface TagObject extends Extensions {
  /**
   * The name of the tag, as the `tags` of the operations give it.
   */
  name: string;

  /**
   * A description of the tag.
   */
  description?: string;

  /**
   * Documentation of the tag outside the document.
   */
  externalDocs?: ExternalDocumentationObject;
}

/**
 * An OAuth Flow Object: the URLs and the scopes of an OAuth 2.0 flow.
 */
export interface OAuthFlowObject extends Extensions {
  /**
   * The URL of the authorization, for the implicit and the authorization code flows.
   */
  authorizationUrl?: string;

  /**
   * The URL of the tokens, for the password, the client credentials and the authorization code flows.
   */
  tokenUrl?: string;

  /**
   * The URL where tokens are refreshed.
   */
  refreshUrl?: string;

  /**
   * The scopes of the flow, each with a short description: an empty record for none.
   */
  scopes: Record<string, string>;
}

/**
 * An OAuth Flows Object: the OAuth 2.0 flows that a security scheme supports.
 */
export interface OAuthFlowsObject extends Extensions {
  /**
   * The implicit flow.
   */
  implicit?: OAuthFlowObject;

  /**
   * The resource owner password flow.
   */
  password?: OAuthFlowObject;

  /**
   * The client credentials flow.
   */
  clientCredentials?: OAuthFlowObject;

  /**
   * The authorization code flow.
   */
  authorizationCode?: OAuthFlowObject;
}

/**
 * A Security Scheme Object: a way to authenticate the requests, by its `type`.
 */
export type SecuritySchemeObject = Extensions & {
  /**
   * A description of the security scheme.
   */
  description?: string;
} & (
    | {
        /**
         * An API key, in a header, a query parameter or a cookie.
         */
        type: 'apiKey';
        /**
         * The name of the header, the query parameter or the cookie.
         */
        name: string;
        /**
         * Where the key is.
         */
        in: 'query' | 'header' | 'cookie';
      }
    | {
        /**
         * An HTTP authentication scheme, in the Authorization header.
         */
        type: 'http';
        /**
         * The name of the scheme, as the IANA registry of HTTP authentication schemes gives it, such as 'bearer'.
         */
        scheme: string;
        /**
         * What a bearer token is, such as 'JWT': a hint for the clients and the tools.
         */
        bearerFormat?: string;
      }
    | {
        /**
         * Mutual TLS: the client authenticates with its certificate.
         */
        type: 'mutualTLS';
      }
    | {
        /**
         * OAuth 2.0.
         */
        type: 'oauth2';
        /**
         * The flows that the scheme supports.
         */
        flows: OAuthFlowsObject;
      }
    | {
        /**
         * OpenID Connect.
         */
        type: 'openIdConnect';
        /**
         * The URL of the OpenID Connect discovery document.
         */
        openIdConnectUrl: string;
      }
  );

/**
 * A Components Object: the objects that the document defines once and refers to with Reference Objects, each by name.
 */
export interface ComponentsObject extends Extensions {
  /**
   * The schemas, by name.
   */
  schemas?: Record<string, SchemaObject>;

  /**
   * The responses, by name.
   */
  responses?: Record<string, ResponseObject | ReferenceObject>;

  /**
   * The parameters, by name.
   */
  parameters?: Record<string, ParameterObject | ReferenceObject>;

  /**
   * The examples, by name.
   */
  examples?: Record<string, ExampleObject | ReferenceObject>;

  /**
   * The request bodies, by name.
   */
  requestBodies?: Record<string, RequestBodyObject | ReferenceObject>;

  /**
   * The headers, by name.
   */
  headers?: Record<string, HeaderObject | ReferenceObject>;

  /**
   * The security schemes, by the name that the security requirements give them.
   */
  securitySchemes?: Record<string, SecuritySchemeObject | ReferenceObject>;

  /**
   * The links, by name.
   */
  links?: Record<string, LinkObject | ReferenceObject>;

  /**
   * The callbacks, by name.
   */
  callbacks?: Record<string, CallbackObject | ReferenceObject>;

  /**
   * The path items, by name.
   */
  pathItems?: Record<string, PathItemObject | ReferenceObject>;
}

/**
 * An OpenAPI 3.1 document.
 */
export interface OpenApiDocument extends Extensions {
  /**
   * The version of the OpenAPI Specification that the document follows, such as '3.1.1'.
   */
  openapi: string;

  /**
   * What the API is, and the version of the document.
   */
  info: InfoObject;

  /**
   * The `$schema` of the Schema Objects that give none.
   */
  jsonSchemaDialect?: string;

  /**
   * The servers of the API.
   */
  servers?: ServerObject[];

  /**
   * The operations of the API, by path, such as '/users/{id}'.
   */
  paths?: Record<string, PathItemObject>;

  /**
   * The requests that the API may send to its clients, by name.
   */
  webhooks?: Record<string, PathItemObject | ReferenceObject>;

  /**
   * The objects that the document defines once and refers to.
   */
  components?: ComponentsObject;

  /**
   * The security requirements of every operation, one of which a request meets, unless an operation gives its own.
   */
  security?: SecurityRequirementObject[];

  /**
   * The tags of the operations, with their descriptions, in the order in which tools may show them.
   */
  tags?: TagObject[];

  /**
   * Documentation of the API outside the document.
   */
  externalDocs?: ExternalDocumentationObject;
}
