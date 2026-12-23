import { ContentType, Controller, Get, JsonController } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';

// NDJSON, JSON Lines and JSON text sequences hold JSON texts, and are no JSON themselves: a text that an action
// returns for them is already written, as one of CSV lines is.

const TYPES = ['application/x-ndjson', 'application/jsonl', 'application/json-seq'];
const LINES = '{"a":1}\n{"a":2}\n';

@Controller('/plain')
class PlainController {
  @Get('/lines')
  @ContentType('application/x-ndjson')
  lines(): unknown {
    return LINES;
  }

  @Get('/failing')
  @ContentType('application/x-ndjson')
  failing(): unknown {
    throw new Error('hidden');
  }
}

@JsonController('/json')
class LinesController {
  @Get('/0')
  @ContentType('application/x-ndjson')
  ndjson(): unknown {
    return LINES;
  }

  @Get('/1')
  @ContentType('application/jsonl')
  jsonLines(): unknown {
    return LINES;
  }

  @Get('/2')
  @ContentType('application/json-seq')
  sequence(): unknown {
    return LINES;
  }

  @Get('/object')
  @ContentType('application/x-ndjson')
  object(): unknown {
    return { a: 1 };
  }
}

describe.each(drivers)('the lines of JSON that an action returns on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [PlainController, LinesController] }));

  async function read(path: string): Promise<[type: string | undefined, body: string]> {
    const response = await fetch(`${server.url}${path}`);
    return [response.headers.get('content-type')?.split(';')[0], await response.text()];
  }

  it('go out as they are', async () => {
    expect(await read('/plain/lines')).toEqual([TYPES[0], LINES]);
    for (const [index, type] of TYPES.entries()) expect(await read(`/json/${index}`)).toEqual([type, LINES]);
  });

  it('are the JSON of an object', async () => {
    expect(await read('/json/object')).toEqual([TYPES[0], '{"a":1}']);
  });

  it('do not make a JSON action of one of a @Controller(), whose errors are text', async () => {
    expect(await read('/plain/failing')).toEqual(['text/plain', 'Internal Server Error']);
  });
});
