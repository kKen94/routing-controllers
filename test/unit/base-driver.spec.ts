import {
  AuthorizationCheckerNotDefinedError,
  Authorized,
  BadRequestError,
  Get,
  getMetadataArgsStorage,
  JsonController,
} from '../../src';
import type { Action, ActionMetadata } from '../../src';
import { ExpressDriver } from '../../src/express';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

// The guards of a driver that a server never reaches, since its startup checks and its parsers rule the cases out: they
// keep a driver that runs without them from failing in another way.

/**
 * A driver whose protected methods the tests call.
 */
class OpenDriver extends ExpressDriver {
  checkAuthorization(actionMetadata: ActionMetadata, action: Action): Promise<void> {
    return this.authorize(actionMetadata, action);
  }

  bodyError(error: unknown): unknown {
    return this.requestBodyError(error);
  }
}

describe('the guards of a driver', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  it('refuses an action with @Authorized() without an authorizationChecker, which the startup check requires', async () => {
    @JsonController()
    class SecretController {
      @Get('/secret')
      @Authorized()
      secret(): string {
        return 'secret';
      }
    }
    const action = defined(actionsOf(SecretController)[0], 'The action');

    await expect(new OpenDriver().checkAuthorization(action, { request: {}, response: {} })).rejects.toBeInstanceOf(
      AuthorizationCheckerNotDefinedError,
    );
  });

  it.each([
    ['a string', 'unexpected end of input'],
    ['undefined', undefined],
    ['null', null],
  ])('answers a failure of a body parser that is %s with a 400, as one without a status', (_case, failure) => {
    const error = new OpenDriver().bodyError(failure);

    expect(error).toBeInstanceOf(BadRequestError);
    expect((error as Error).message).toBe('The request body cannot be parsed.');
  });
});
