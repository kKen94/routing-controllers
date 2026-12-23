import { MaxDepthExceededError, plainToInstance, Transform, Type } from '@kken94/class-transformer';
import {
  IsInt,
  IsOptional,
  toStandardSchema,
  ValidateNested,
  ValidationDepthExceededError,
} from '@kken94/class-validator';
import { Body, Get, JsonController, Post, QueryParam } from '../../src';
import type { ErrorFormatter } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// class-transformer and class-validator stop at a value nested deeper than their maxDepth option, 64 levels by
// default, with an error of their own instead of overflowing the stack. A request is what sends such a value: the
// server answers it with a 400 that names the limit, never with the 500 of a stack overflow.

class Node {
  @IsInt()
  value!: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => Node)
  child?: Node;
}

/**
 * A chain of nodes, nested `levels` deep: each node is a level, the first one included.
 */
function chain(levels: number): Record<string, unknown> {
  let node: Record<string, unknown> = { value: levels };
  for (let level = levels - 1; level > 0; level--) node = { value: level, child: node };
  return node;
}

/**
 * The depth of a chain of nodes that the action received.
 */
function depthOf(node: Node | undefined): number {
  let depth = 0;
  for (let current = node; current !== undefined; current = current.child) depth++;
  return depth;
}

class Unconvertible {
  @IsInt()
  @Transform(() => {
    throw new Error('The value cannot be converted.');
  })
  value!: number;
}

@JsonController('/depth')
class DepthController {
  @Post('/node')
  node(@Body() node: Node): unknown {
    return { depth: depthOf(node), instance: node instanceof Node };
  }

  // class-transformer may build deeper values here, so that class-validator meets the limit first.
  @Post('/validated')
  validated(@Body({ transform: { maxDepth: 1000 } }) node: Node): unknown {
    return { depth: depthOf(node) };
  }

  @Post('/schema')
  schema(
    @Body({ schema: toStandardSchema(Node, { transform: plain => plainToInstance(Node, plain) }) }) node: Node,
  ): unknown {
    return { depth: depthOf(node) };
  }

  @Post('/nodes')
  nodes(@Body({ type: Node }) nodes: Node[]): unknown {
    return { depths: nodes.map(depthOf) };
  }

  @Post('/unconvertible')
  unconvertible(@Body() body: Unconvertible): unknown {
    return body;
  }

  @Get('/filter')
  filter(@QueryParam('filter') filter: Node): unknown {
    return { depth: depthOf(filter) };
  }

  @Get('/circular')
  circular(): unknown {
    const node: Record<string, unknown> = { value: 1 };
    node.child = node;
    return node;
  }
}

describe.each(drivers)('values nested deeper than the transformation and the validation walk on %s', (_, create) => {
  const errors: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    errors.push(error);
    return response;
  };
  const server = serve(() => create({ controllers: [DepthController], errorFormatter }));

  beforeEach(() => {
    errors.length = 0;
  });

  async function post(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}/depth/${path}`, jsonRequest(body));
    return { status: response.status, body: await response.json() };
  }

  function tooDeep(detail: string, members: Record<string, unknown> = {}): { status: number; body: unknown } {
    return { status: 400, body: problem(400, 'ParamDepthExceededError', detail, members) };
  }

  it('builds and validates a value as deep as the limit of class-transformer', async () => {
    expect(await post('node', chain(64))).toEqual({ status: 200, body: { depth: 64, instance: true } });
  });

  it('answers a value one level deeper than class-transformer builds with a 400', async () => {
    expect(await post('node', chain(65))).toEqual(
      tooDeep('Request body is invalid: it is nested more than 64 levels deep.'),
    );
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).cause).toBeInstanceOf(MaxDepthExceededError);
    expect(errors[0]).toMatchObject({ httpCode: 400, maxDepth: 64 });
  });

  it('answers a value one level deeper than class-validator validates with a 400', async () => {
    expect(await post('validated', chain(64))).toEqual({ status: 200, body: { depth: 64 } });
    expect(await post('validated', chain(65))).toEqual(
      tooDeep('Request body is invalid: it is nested more than 64 levels deep.'),
    );
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).cause).toBeInstanceOf(ValidationDepthExceededError);
  });

  it('answers a deep item of a list with a 400 too', async () => {
    expect(await post('nodes', [chain(1), chain(63)])).toEqual({ status: 200, body: { depths: [1, 63] } });
    expect(await post('nodes', [chain(1), chain(65)])).toEqual(
      tooDeep('Request body is invalid: it is nested more than 64 levels deep.'),
    );
  });

  it('answers it with a 400 too when a schema that toStandardSchema() makes of the class checks the body', async () => {
    expect(await post('schema', chain(64))).toEqual({ status: 200, body: { depth: 64 } });
    expect(await post('schema', chain(65))).toMatchObject({
      status: 400,
      body: { name: 'ParamSchemaError', errors: [{ path: [] }] },
    });
  });

  it('names the parameter whose value is too deep', async () => {
    const filter = (levels: number): Promise<Response> =>
      fetch(`${server.url}/depth/filter?filter=${encodeURIComponent(JSON.stringify(chain(levels)))}`);

    expect(await (await filter(64)).json()).toEqual({ depth: 64 });
    const response = await filter(65);
    expect({ status: response.status, body: await response.json() }).toEqual(
      tooDeep('Query parameter "filter" is invalid: it is nested more than 64 levels deep.', { paramName: 'filter' }),
    );
  });

  it('keeps the other errors of class-transformer faults of the server', async () => {
    const response = await fetch(`${server.url}/depth/unconvertible`, jsonRequest({ value: 1 }));

    expect(response.status).toBe(500);
    expect(errors).toEqual([new Error('The value cannot be converted.')]);
  });

  it('keeps a result that nests without end a fault of the server', async () => {
    const response = await fetch(`${server.url}/depth/circular`);

    expect(response.status).toBe(500);
    expect(errors[0]).toBeInstanceOf(MaxDepthExceededError);
  });
});
