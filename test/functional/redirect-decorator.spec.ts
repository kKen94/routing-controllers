import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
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
