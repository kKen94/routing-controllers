// The error classes and the errorFormatter, as strict projects compile against them.
import { BadRequestError, HttpError, NotFoundError, OnUndefined, ParamValidationError } from '../../src/index.js';
import type { ErrorFormatter, ErrorResponse, ProblemDetails, RoutingControllersOptions } from '../../src/index.js';

// A subclass of the application needs no Object.setPrototypeOf, and shapes its JSON body with a toJSON() of any type:
// HttpError declares none, so `override` is not needed under noImplicitOverride.
export class UserNotFoundError extends NotFoundError {
  readonly userId: string;

  constructor(userId: string) {
    super(`User ${userId} was not found.`, { cause: new Error('no row') });
    this.userId = userId;
  }

  toJSON(): { code: string; userId: string } {
    return { code: 'USER_NOT_FOUND', userId: this.userId };
  }
}

// One that adds to the problem details builds its toJSON() on them.
export class OrderConflictError extends HttpError {
  readonly orderId: string;

  constructor(orderId: string) {
    super(409, 'The order was changed by another request.', { headers: { 'Retry-After': '5' } });
    this.orderId = orderId;
  }

  toJSON(): ProblemDetails {
    return { ...this.toProblemDetails(), type: 'https://example.com/problems/order-conflict', orderId: this.orderId };
  }
}

// @ts-expect-error: the values of the headers are strings
new HttpError(503, 'Down.', { headers: { 'Retry-After': 5 } });

export class GoneError extends HttpError {
  constructor() {
    super(410, 'Gone.');
  }
}

// The error classes still fit @OnUndefined(), which creates them with the action.
export class Controller {
  @OnUndefined(NotFoundError)
  @OnUndefined(GoneError)
  find(): undefined {
    return undefined;
  }
}

// @ts-expect-error: the message is a string
new BadRequestError(400);

const formatter: ErrorFormatter = (error, action, response): ErrorResponse => {
  const request = action.request as { url: string };
  if (error instanceof ParamValidationError) return { status: 422, body: { errors: error.errors, url: request.url } };
  return { status: response.status, body: response.body };
};

export const options: RoutingControllersOptions = { errorFormatter: formatter, development: false };

// @ts-expect-error: a formatter returns a response with a status
export const missingStatus: RoutingControllersOptions = { errorFormatter: () => ({ body: 'x' }) };

// @ts-expect-error: errorOverridingMap is removed; errorFormatter replaces it
export const removed: RoutingControllersOptions = { errorOverridingMap: {} };
