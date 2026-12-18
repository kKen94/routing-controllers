import { Body, getMetadataArgsStorage, JsonController, Post, QueryParam } from '../../src';
import type { RoutingControllersOptions } from '../../src';
import type { OperationObject } from '../../src/openapi';
import { documentOf, operationsById } from '../utilities/openapi';

// The tests of routing-controllers-openapi 5.0.1's options.test.ts, on the API and the OpenAPI 3.1 output of the port.
// The options are those of the server, which the generator reads through MetadataBuilder.

describe('options', () => {
  let controllers: RoutingControllersOptions['controllers'];
  const operations = async (options: RoutingControllersOptions = {}): Promise<Record<string, OperationObject>> =>
    operationsById(await documentOf({ ...options, controllers }));

  beforeEach(() => {
    getMetadataArgsStorage().reset();

    class CreateUserBody {}
    class ParamType {}

    @JsonController('/users')
    class UsersController {
      @Post('/:userId')
      createUser(
        @QueryParam('from') from: number,
        @QueryParam('to', { required: false }) to: number,
        @Body({ type: CreateUserBody }) body: CreateUserBody[],
      ) {
        return [from, to, body];
      }

      // 5.0.1 had both actions on POST /users/:userId, which answers only one of them.
      @Post('/many/:userId')
      createManyUsers(@QueryParam('param', { type: ParamType }) param: string, @Body() body: CreateUserBody[]) {
        return [param, body];
      }
    }

    controllers = [UsersController];
  });

  it('sets path parameter always as required regardless of options', async () => {
    expect((await operations())['UsersController.createUser']?.parameters?.[0]).toMatchObject({
      in: 'path',
      required: true,
    });
    const optional = await operations({ defaults: { paramOptions: { required: false } } });
    expect(optional['UsersController.createUser']?.parameters?.[0]).toMatchObject({ in: 'path', required: true });
  });

  it('sets query parameter optional by default', async () => {
    expect((await operations())['UsersController.createUser']?.parameters?.[1]).toMatchObject({
      in: 'query',
      name: 'from',
      required: false,
    });
  });

  it('sets query parameter required as per global options', async () => {
    const required = await operations({ defaults: { paramOptions: { required: true } } });
    expect(required['UsersController.createUser']?.parameters?.[1]).toMatchObject({ name: 'from', required: true });
  });

  it('uses local required option over the global one', async () => {
    const required = await operations({ defaults: { paramOptions: { required: true } } });
    expect(required['UsersController.createUser']?.parameters?.[2]).toMatchObject({ name: 'to', required: false });
  });

  it('uses the explicit `type` parameter to override request query type', async () => {
    // The server parses a query value of a class as JSON, which a JSON content describes.
    expect((await operations())['UsersController.createManyUsers']?.parameters?.[1]).toEqual({
      in: 'query',
      name: 'param',
      required: false,
      content: { 'application/json': { schema: { $ref: '#/components/schemas/ParamType' } } },
    });
  });

  it('uses the explicit `type` parameter to override array request body item type', async () => {
    expect((await operations())['UsersController.createUser']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: { items: { $ref: '#/components/schemas/CreateUserBody' }, type: 'array' },
        },
      },
      required: false,
    });
  });

  it('set inner schema as {} if array request body item type is not explicitly defined', async () => {
    // Without a class for the items, the items are not described.
    expect((await operations())['UsersController.createManyUsers']?.requestBody).toEqual({
      content: { 'application/json': { schema: { type: 'array' } } },
      required: false,
    });
  });
});
