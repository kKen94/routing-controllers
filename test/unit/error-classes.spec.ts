import { ValidationError } from '@kken94/class-validator';
import {
  AccessDeniedError,
  AuthorizationCheckerNotDefinedError,
  AuthorizationRequiredError,
  BadRequestError,
  CurrentUserCheckerNotDefinedError,
  ForbiddenError,
  HttpError,
  InternalServerError,
  MethodNotAllowedError,
  NotAcceptableError,
  NotFoundError,
  ParamConfigurationError,
  ParamDepthExceededError,
  ParameterParseJsonError,
  ParamMetadata,
  ParamNormalizationError,
  ParamRequiredError,
  ParamSchemaError,
  ParamType,
  ParamValidationError,
  PayloadTooLargeError,
  UnauthorizedError,
  UnprocessableEntityError,
  UnsupportedMediaTypeError,
} from '../../src';
import * as library from '../../src';
import { problem } from '../utilities/problems';

// The error classes of the library: subclasses that work, names on the prototype, one
// stack that starts with the name and the message, causes, and messages that never quote the request.

/**
 * A parameter as the messages read it.
 */
function param(type: ParamType, name?: string, index: number = 0): ParamMetadata {
  return { type, name, index } as ParamMetadata;
}

/**
 * A validation error of class-validator.
 */
function failure(
  property: string,
  constraints?: Record<string, string>,
  children?: ValidationError[],
): ValidationError {
  const error = new ValidationError();
  error.property = property;
  if (constraints !== undefined) error.constraints = constraints;
  if (children !== undefined) error.children = children;
  return error;
}

const httpErrors: [new (message?: string) => HttpError, number, string, new (...args: never[]) => Error][] = [
  [BadRequestError, 400, 'BadRequestError', HttpError],
  [UnauthorizedError, 401, 'UnauthorizedError', HttpError],
  [ForbiddenError, 403, 'ForbiddenError', HttpError],
  [NotFoundError, 404, 'NotFoundError', HttpError],
  [MethodNotAllowedError, 405, 'MethodNotAllowedError', HttpError],
  [NotAcceptableError, 406, 'NotAcceptableError', HttpError],
  [PayloadTooLargeError, 413, 'PayloadTooLargeError', HttpError],
  [UnsupportedMediaTypeError, 415, 'UnsupportedMediaTypeError', HttpError],
  [UnprocessableEntityError, 422, 'UnprocessableEntityError', HttpError],
  [InternalServerError, 500, 'InternalServerError', HttpError],
  [AccessDeniedError, 403, 'AccessDeniedError', ForbiddenError],
  [AuthorizationRequiredError, 401, 'AuthorizationRequiredError', UnauthorizedError],
];

describe('the HTTP error classes', () => {
  it.each(httpErrors)('%p has its status, its name and its parents', (ErrorClass, status, name, Parent) => {
    const error = new ErrorClass('The message.');

    expect(error.httpCode).toBe(status);
    expect(error.message).toBe('The message.');
    expect(error.name).toBe(name);
    expect(error).toBeInstanceOf(ErrorClass);
    expect(error).toBeInstanceOf(Parent);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toBeInstanceOf(Error);
    // The name lives on the prototype, as in the forks: it is no field of each error, and JSON never copies it. It is a
    // property like the name of Error.prototype.
    expect(Object.hasOwn(error, 'name')).toBe(false);
    expect(Object.getOwnPropertyDescriptor(ErrorClass.prototype, 'name')).toEqual({
      ...Object.getOwnPropertyDescriptor(Error.prototype, 'name'),
      value: name,
    });
  });

  it('carry the marks that 1.x gives them, by which the copies of the library recognize their errors', () => {
    const marks: Record<string, string> = {
      HttpError: 'http-error',
      BadRequestError: 'bad-request-error',
      ForbiddenError: 'forbidden-error',
      InternalServerError: 'internal-server-error',
      MethodNotAllowedError: 'method-not-allowed-error',
      NotAcceptableError: 'not-acceptable-error',
      NotFoundError: 'not-found-error',
      PayloadTooLargeError: 'payload-too-large-error',
      UnauthorizedError: 'unauthorized-error',
      UnprocessableEntityError: 'unprocessable-entity-error',
      UnsupportedMediaTypeError: 'unsupported-media-type-error',
      AccessDeniedError: 'access-denied-error',
      AuthorizationCheckerNotDefinedError: 'authorization-checker-not-defined-error',
      AuthorizationRequiredError: 'authorization-required-error',
      CurrentUserCheckerNotDefinedError: 'current-user-checker-not-defined-error',
      ParamConfigurationError: 'param-configuration-error',
      ParamDepthExceededError: 'param-depth-exceeded-error',
      ParamNormalizationError: 'param-normalization-error',
      ParamRequiredError: 'param-required-error',
      ParamSchemaError: 'param-schema-error',
      ParamValidationError: 'param-validation-error',
      ParameterParseJsonError: 'parameter-parse-json-error',
      ResponseValidationError: 'response-validation-error',
    };
    const found = Object.entries(library)
      .map(([name, value]) => [name, (value as { prototype?: unknown }).prototype] as const)
      .filter(([, prototype]) => prototype instanceof Error)
      .map(([name, prototype]) => [name, Object.getOwnPropertySymbols(prototype).map(key => Symbol.keyFor(key))]);

    expect(Object.fromEntries(found)).toEqual(
      Object.fromEntries(
        Object.entries(marks).map(([name, mark]) => [name, [`@kken94/routing-controllers.${mark}.v1`]]),
      ),
    );
  });

  it.each(httpErrors)('%p has one stack, which starts with its name and its message (#29)', ErrorClass => {
    const error = new ErrorClass('The message.');

    // 0.x replaced the stack with a second one, whose first line was a bare 'Error'.
    expect(error.stack?.split('\n')[0]).toBe(`${error.name}: The message.`);
  });

  it('passes the cause of an error on', () => {
    const cause = new Error('connection refused');

    expect(new HttpError(503, 'Unavailable.', { cause }).cause).toBe(cause);
    expect(new NotFoundError('Missing.', { cause }).cause).toBe(cause);
    expect(new AccessDeniedError('Denied.', { cause }).cause).toBe(cause);
  });

  it('takes no message from @OnUndefined() and @OnNull(), which create the error class with the action', () => {
    const action = { request: { url: '/users?token=secret' }, response: {} } as unknown as string;

    expect(new NotFoundError(action).message).toBe('');
    expect(new HttpError(404, action).message).toBe('');
    expect(new AccessDeniedError(action).message).toBe('Access is denied.');
  });

  it('gives the authorization errors messages that never name the request (#24)', () => {
    expect(new AuthorizationRequiredError().message).toBe('Authorization is required.');
    expect(new AccessDeniedError().message).toBe('Access is denied.');
    expect(new AuthorizationRequiredError('Log in first.').message).toBe('Log in first.');
  });

  it('names the checkers that the configuration errors need', () => {
    expect(String(new AuthorizationCheckerNotDefinedError())).toBe(
      'AuthorizationCheckerNotDefinedError: @Authorized() needs the authorizationChecker option, the function that ' +
        'decides who can run an action: pass it to the server factory with the controllers.',
    );
    expect(String(new CurrentUserCheckerNotDefinedError())).toBe(
      'CurrentUserCheckerNotDefinedError: @CurrentUser() needs the currentUserChecker option, the function that gives ' +
        'the user of a request: pass it to the server factory with the controllers.',
    );
    expect(new AuthorizationCheckerNotDefinedError()).toBeInstanceOf(InternalServerError);
  });

  it('has the headers of its options in a copy, and none without them', () => {
    const headers = { Allow: 'GET' };
    const error = new HttpError(405, 'Use GET.', { headers });

    expect(error.headers).toEqual(headers);
    expect(error.headers).not.toBe(headers);
    expect(new HttpError(405, 'Use GET.').headers).toBeUndefined();
    expect(new HttpError(405, 'Use GET.', {}).headers).toBeUndefined();
  });
});

describe('the subclasses of the application (#5)', () => {
  class UserNotFoundError extends NotFoundError {
    userId: string;

    constructor(userId: string) {
      super(`User ${userId} was not found.`);
      this.userId = userId;
    }

    toJSON(): unknown {
      return { code: 'USER_NOT_FOUND', userId: this.userId };
    }
  }

  class QuotaError extends HttpError {
    constructor() {
      super(429, 'Too many requests.');
    }
  }

  class NamedError extends BadRequestError {
    static {
      this.prototype.name = 'NamedError';
    }
  }

  class AssignedError extends HttpError {
    constructor() {
      super(402);
      this.name = 'PaymentError';
    }
  }

  class DeclaredError extends HttpError {
    override name = 'PaymentError';
  }

  class LegacyError extends HttpError {
    constructor() {
      super(409, 'Conflict.');
      // The 0.x documentation told subclasses to do this; it now changes nothing.
      Object.setPrototypeOf(this, LegacyError.prototype);
    }
  }

  it('are instances of their own class, with their own methods', () => {
    const error = new UserNotFoundError('7');

    expect(error).toBeInstanceOf(UserNotFoundError);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(HttpError);
    expect(error.toJSON()).toEqual({ code: 'USER_NOT_FOUND', userId: '7' });
    expect(new NotFoundError()).not.toBeInstanceOf(UserNotFoundError);
  });

  it('build their own JSON body on the problem details, which HttpError gives without declaring a toJSON()', () => {
    const error = new UserNotFoundError('7');

    // No toJSON() on HttpError: the toJSON() of a subclass may return any type, and needs no override.
    expect('toJSON' in new HttpError(400)).toBe(false);
    expect(error.toProblemDetails()).toEqual(problem(404, 'NotFoundError', 'User 7 was not found.'));
    expect(new QuotaError().toProblemDetails()).toEqual(problem(429, 'QuotaError', 'Too many requests.'));
    expect(new NotFoundError('Not Found').toProblemDetails()).toEqual(problem(404, 'NotFoundError'));
    // A status without a reason phrase has no title.
    expect(Object.keys(new HttpError(499).toProblemDetails())).toEqual(['type', 'status', 'name']);
  });

  it('take the name of their class when they extend HttpError, and else the name of the class they extend', () => {
    expect(new QuotaError().name).toBe('QuotaError');
    expect(new QuotaError().stack?.split('\n')[0]).toBe('QuotaError: Too many requests.');
    expect(new UserNotFoundError('7').name).toBe('NotFoundError');
    expect(new NamedError('Wrong.').name).toBe('NamedError');
    expect(new NamedError('Wrong.').stack?.split('\n')[0]).toBe('NamedError: Wrong.');
  });

  it('have no instance among the values that are no object', () => {
    const values: unknown[] = [undefined, null, 'Not Found', 404];
    expect(values.filter(value => value instanceof HttpError || value instanceof ParamConfigurationError)).toEqual([]);
  });

  it('can give their errors another name, in the constructor or in a field', () => {
    expect(new AssignedError().name).toBe('PaymentError');
    expect(new DeclaredError(402).name).toBe('PaymentError');
  });

  it('keep working when they still call Object.setPrototypeOf', () => {
    const error = new LegacyError();

    expect(error).toBeInstanceOf(LegacyError);
    expect(error.name).toBe('LegacyError');
    expect(error.httpCode).toBe(409);
  });
});

describe('the parameter errors', () => {
  it.each<[ParamType, string | undefined, string]>([
    ['param', 'id', 'Parameter "id" is required.'],
    ['body', undefined, 'Request body is required.'],
    ['body-param', 'email', 'Body parameter "email" is required.'],
    ['query', 'limit', 'Query parameter "limit" is required.'],
    ['queries', undefined, 'Query string is required.'],
    ['header', 'authorization', 'Header "authorization" is required.'],
    ['headers', undefined, 'Request headers are required.'],
    ['cookie', 'session', 'Cookie "session" is required.'],
    ['cookies', undefined, 'Cookies are required.'],
    ['params', undefined, 'Route parameters are required.'],
    ['file', 'avatar', 'Uploaded file "avatar" is required.'],
    ['files', 'photos', 'Uploaded files "photos" are required.'],
    ['session', undefined, 'Session is required.'],
    ['session-param', 'user', 'Session property "user" is required.'],
    ['state', 'user', 'State "user" is required.'],
    ['state', undefined, 'State is required.'],
    ['custom-converter', undefined, 'Parameter 2 is required.'],
  ])('ParamRequiredError names a %s parameter without the request (#24)', (type, name, message) => {
    const error = new ParamRequiredError(param(type, name, 2));

    expect(error.message).toBe(message);
    expect(error.httpCode).toBe(400);
    expect(error).toBeInstanceOf(BadRequestError);
  });

  it('never quote the value of the request in ParamNormalizationError and ParameterParseJsonError (#21)', () => {
    const cause = new SyntaxError('Unexpected token <');

    const normalization = new ParamNormalizationError('n', 'number');
    const json = new ParameterParseJsonError('filter', { cause });

    expect(normalization.message).toBe('Given parameter n is invalid: its value cannot be parsed into number.');
    expect(json.message).toBe('Given parameter filter is invalid: its value is not valid JSON.');
    expect(json.cause).toBe(cause);
    expect(json).toBeInstanceOf(BadRequestError);
  });

  it('ParamValidationError lists the failed properties and constraints in its message (#38)', () => {
    const errors = [
      failure('email', { isEmail: 'email must be an email' }),
      failure('address', {}, [failure('street', { isString: 'street must be a string' })]),
      failure('12', {}, [failure('name', { minLength: 'too short', isString: 'not a string' })]),
    ];

    const error = new ParamValidationError(param('body'), errors);

    expect(error.message).toBe(
      'Request body is invalid: email (isEmail), address.street (isString), [12].name (minLength, isString)',
    );
    expect(error.errors).toBe(errors);
    expect(error.httpCode).toBe(400);
  });

  it('ParamValidationError writes the property names that the request chose so that they cannot break the message', () => {
    const long = 'x'.repeat(100);
    const errors = [
      failure('', { samePasswords: 'the passwords must match' }),
      failure('bad\nname', { whitelistValidation: 'property bad\nname should not exist' }),
      failure('2nd', { whitelistValidation: 'property 2nd should not exist' }),
      failure(long, { whitelistValidation: 'property should not exist' }),
    ];

    const error = new ParamValidationError(param('query', 'filter'), errors);

    expect(error.message).toBe(
      `Query parameter "filter" is invalid: samePasswords, ["bad\\nname"] (whitelistValidation), ["2nd"] ` +
        `(whitelistValidation), ${'x'.repeat(64)}... (whitelistValidation)`,
    );
    expect(error.message).not.toContain('\n');
  });

  it('ParamValidationError gives the message of unknownValue, whose name does not say what is wrong', () => {
    const messageOf = (errors: ValidationError[]): string => new ParamValidationError(param('body'), errors).message;
    const unknownValue = 'the value must be an object, not an array';

    expect(messageOf([failure('', { unknownValue })])).toBe(`Request body is invalid: ${unknownValue}`);
    expect(messageOf([failure('2', {}, [failure('', { unknownValue })])])).toBe(
      `Request body is invalid: [2] (${unknownValue})`,
    );
    // The message is empty when the options dismiss the default messages.
    expect(messageOf([failure('', { unknownValue: '' })])).toBe('Request body is invalid: unknownValue');
  });

  it('ParamValidationError lists ten failed properties at most', () => {
    const errors = Array.from({ length: 13 }, (_, index) => failure(`field${String(index)}`, { isString: '' }));

    const error = new ParamValidationError(param('body'), errors);

    expect(error.message).toMatch(/field9 \(isString\) and 3 more$/);
    expect(error.message).not.toContain('field10');
    expect(new ParamValidationError(param('body'), errors.slice(0, 10)).message).toMatch(/field9 \(isString\)$/);
  });

  it('ParamValidationError sends its errors, and the name of a named parameter, as JSON', () => {
    const errors = [failure('name', { isString: 'name must be a string' })];

    expect(new ParamValidationError(param('query', 'filter'), errors).toJSON()).toEqual(
      problem(400, 'ParamValidationError', 'Query parameter "filter" is invalid: name (isString)', {
        errors,
        paramName: 'filter',
      }),
    );
    expect(new ParamValidationError(param('body'), errors).toJSON()).toEqual(
      problem(400, 'ParamValidationError', 'Request body is invalid: name (isString)', { errors }),
    );
    expect(new ParamValidationError(param('body'), errors).toProblemDetails()).toHaveProperty('errors', errors);
    expect(new ParamValidationError(param('body'), []).message).toBe('Request body is invalid.');
  });

  it.each([
    ['ParamValidationError', (of: ParamMetadata) => new ParamValidationError(of, [])],
    ['ParamSchemaError', (of: ParamMetadata) => new ParamSchemaError(of, [])],
    ['ParamDepthExceededError', (of: ParamMetadata) => new ParamDepthExceededError(of, 64)],
  ])('%s has a paramName, in itself and in its body, only when the parameter has a name', (_name, create) => {
    const named = create(param('query', 'filter'));
    const unnamed = create(param('body'));

    expect(named.paramName).toBe('filter');
    expect(named.toProblemDetails()).toHaveProperty('paramName', 'filter');
    expect(Object.keys(unnamed)).not.toContain('paramName');
    expect(Object.keys(unnamed.toProblemDetails())).not.toContain('paramName');
  });

  it('ParamConfigurationError is a TypeError named on its prototype', () => {
    const error = new ParamConfigurationError([]);

    expect(error).toBeInstanceOf(ParamConfigurationError);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.name).toBe('ParamConfigurationError');
    expect(Object.hasOwn(error, 'name')).toBe(false);
    expect(error.stack?.split('\n')[0]).toBe(
      'ParamConfigurationError: 0 parameters of the controllers cannot be handled:',
    );

    const limit = { className: 'UserController', method: 'list', index: 0, decorator: "@QueryParam('limit')" };
    expect(new ParamConfigurationError([{ ...limit, message: 'no type.' }]).message).toBe(
      "1 parameter of the controllers cannot be handled:\n- UserController.list, parameter 0 (@QueryParam('limit')): " +
        'no type.',
    );
  });
});
