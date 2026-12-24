import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { redirectTarget } from '../../src/utils/redirect.util';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';

// The client does not follow the redirects: the tests read where they lead, and stay on the machine whatever the
// target.
describe.each(drivers)('dynamic redirect on %s', (_driver, create) => {
  @JsonController()
  class RedirectController {
    @Get('/template')
    @Redirect('/users/:owner')
    template(): unknown {
      return { owner: 'pleerock', repo: 'routing-controllers' };
    }

    @Get('/original')
    @Redirect('/users/pleerock')
    original(): void {
      // Empty
    }

    @Get('/override')
    @Redirect('https://api.github.com')
    override(): string {
      return '/users/pleerock';
    }
  }

  const server = serve(() => create({ controllers: [RedirectController] }));

  async function redirectOf(path: string): Promise<[number, string | null]> {
    const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
    return [response.status, response.headers.get('location')];
  }

  it('fills the template of @Redirect with the result of the action', async () => {
    expect(await redirectOf('/template')).toEqual([302, '/users/pleerock']);
  });

  it('redirects to the URL that the action returns instead of the one of @Redirect', async () => {
    expect(await redirectOf('/override')).toEqual([302, '/users/pleerock']);
  });

  it('redirects to the URL of @Redirect when the action returns nothing', async () => {
    expect(await redirectOf('/original')).toEqual([302, '/users/pleerock']);
  });
});

describe('the template of @Redirect', () => {
  it.each([
    [undefined, 'undefined'],
    [null, 'null'],
    [['a'], 'an array'],
    [{ id: 1 }, 'an object'],
  ])('refuses %j, which is no part of a URL', (owner, given) => {
    expect(() => redirectTarget('/users/:owner', { owner })).toThrow(
      new TypeError(`The @Redirect() template '/users/:owner' needs a string or a number for :owner, not ${given}.`),
    );
  });

  it('takes every value that has a text, encoded', () => {
    const values = { text: 'a/b', empty: '', zero: 0, big: 9007199254740993n, flag: false };

    expect(redirectTarget('/:text/:empty/:zero/:big/:flag', values)).toBe('/a%2Fb//0/9007199254740993/false');
  });
});
