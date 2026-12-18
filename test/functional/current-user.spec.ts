import { IsString, MinLength } from '@kken94/class-validator';
import { Body } from '../../src/decorators/body.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { CurrentUser } from '../../src/decorators/current-user.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest, later } from '../utilities/requests';
import { problem } from '../utilities/problems';

// The currentUserChecker runs before the other parameters are read: a required @CurrentUser() answers an anonymous
// request with a 401 before the body is validated, so that a client without a user learns nothing of the rules of the
// body, whatever the order of the parameters and however long the checker takes.

class NewNote {
  @IsString()
  @MinLength(3)
  text: string;
}

interface User {
  name: string;
}

const steps: string[] = [];

const Recorded = createParamDecorator({
  value: () => {
    steps.push('other parameter');
    return 'recorded';
  },
});

@JsonController('/notes')
class NoteController {
  @Post('/')
  create(@Body() note: NewNote, @CurrentUser({ required: true }) user: User): unknown {
    return { text: note.text, author: user.name };
  }

  @Post('/ordered')
  ordered(@Recorded recorded: string, @CurrentUser() user?: User): unknown {
    return { recorded, user: user?.name ?? null };
  }
}

describe.each(drivers)('@CurrentUser() on %s', (_driver, create) => {
  const server = serve(() =>
    create({
      controllers: [NoteController],
      // The user comes on a later turn of the event loop, as from a store; the validation of the body would end first.
      currentUserChecker: async action => {
        const token = (action.request as { headers: Record<string, unknown> }).headers['x-user'];
        const user = await later(typeof token === 'string' ? { name: token } : undefined);
        steps.push('current user');
        return user;
      },
    }),
  );

  it('answers an anonymous request with a 401 before it validates the body', async () => {
    const response = await fetch(`${server.url}/notes`, jsonRequest({ text: 1 }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(problem(401, 'AuthorizationRequiredError', 'Authorization is required.'));
  });

  it('validates the body of a request with a user', async () => {
    const invalid = await fetch(`${server.url}/notes`, {
      ...jsonRequest({ text: 1 }),
      headers: { 'content-type': 'application/json', 'x-user': 'ada' },
    });
    expect(invalid.status).toBe(400);
    const valid = await fetch(`${server.url}/notes`, {
      ...jsonRequest({ text: 'a note' }),
      headers: { 'content-type': 'application/json', 'x-user': 'ada' },
    });
    expect(await valid.json()).toEqual({ text: 'a note', author: 'ada' });
  });

  it('reads the other parameters once the current user is known, whatever their order', async () => {
    steps.length = 0;
    const response = await fetch(`${server.url}/notes/ordered`, {
      method: 'POST',
      headers: { 'x-user': 'ada' },
    });
    expect(await response.json()).toEqual({ recorded: 'recorded', user: 'ada' });
    expect(steps).toEqual(['current user', 'other parameter']);
  });
});
