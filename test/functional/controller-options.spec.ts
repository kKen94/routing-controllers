import { Exclude, Expose } from '@kken94/class-transformer';
import { Body } from '../../src/decorators/body.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

describe.each(drivers)('controller options on %s', (_driver, create) => {
  let initializedUser: any;
  const user = { firstName: 'Umed', lastName: 'Khudoiberdiev' };

  @Exclude()
  class UserModel {
    @Expose()
    firstName: string;

    lastName: string;
  }

  function handler(user: UserModel): UserModel {
    initializedUser = user;
    const ret = new UserModel();
    ret.firstName = user.firstName;
    ret.lastName = user.lastName;
    return ret;
  }

  @JsonController('/default')
  class DefaultController {
    @Post('/')
    postUsers(@Body() user: UserModel): UserModel {
      return handler(user);
    }
  }

  @JsonController('/transform', { transformRequest: true, transformResponse: true })
  class TransformController {
    @Post('/')
    postUsers(@Body() user: UserModel): UserModel {
      return handler(user);
    }
  }

  @JsonController('/noTransform', { transformRequest: false, transformResponse: false })
  class NoTransformController {
    @Post('/')
    postUsers(@Body() user: UserModel): UserModel {
      return handler(user);
    }
  }

  // The model has no validation rules: these tests are about transformation only.
  const server = serve(() =>
    create({
      controllers: [DefaultController, TransformController, NoTransformController],
      validation: false,
    }),
  );

  beforeEach(() => {
    initializedUser = undefined;
  });

  it('controller transform is enabled by default', async () => {
    const response = await fetch(`${server.url}/default`, jsonRequest(user));
    expect(initializedUser).toBeInstanceOf(UserModel);
    expect(initializedUser.lastName).toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('lastName');
  });

  it('when controller transform is enabled', async () => {
    const response = await fetch(`${server.url}/transform`, jsonRequest(user));
    expect(initializedUser).toBeInstanceOf(UserModel);
    expect(initializedUser.lastName).toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('lastName');
  });

  it('when controller transform is disabled', async () => {
    const response = await fetch(`${server.url}/noTransform`, jsonRequest(user));
    expect(initializedUser).toMatchObject(user);
    expect(initializedUser.lastName).toBeDefined();
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('lastName');
  });
});
