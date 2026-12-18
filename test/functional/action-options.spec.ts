import { Exclude, Expose } from '@kken94/class-transformer';
import { Body } from '../../src/decorators/body.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

describe.each(drivers)('action options on %s', (_driver, create) => {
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
    ret.lastName = user.lastName || 'default';
    return ret;
  }

  @JsonController('', { transformResponse: false })
  class NoTransformResponseController {
    @Post('/default')
    default(@Body() user: UserModel): UserModel {
      return handler(user);
    }

    @Post('/transformRequestOnly', { transformRequest: true, transformResponse: false })
    transformRequestOnly(@Body() user: UserModel): UserModel {
      return handler(user);
    }

    @Post('/transformResponseOnly', { transformRequest: false, transformResponse: true })
    transformResponseOnly(@Body() user: UserModel): UserModel {
      return handler(user);
    }
  }

  // The model has no validation rules: these tests are about transformation only.
  const server = serve(() => create({ controllers: [NoTransformResponseController], validation: false }));

  beforeEach(() => {
    initializedUser = undefined;
  });

  it('should use controller options when action transform options are not set', async () => {
    const response = await fetch(`${server.url}/default`, jsonRequest(user));
    expect(initializedUser).toBeInstanceOf(UserModel);
    expect(initializedUser.lastName).toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('lastName', 'default');
  });

  it('should override controller options with action transformRequest option', async () => {
    const response = await fetch(`${server.url}/transformRequestOnly`, jsonRequest(user));
    expect(initializedUser).toBeInstanceOf(UserModel);
    expect(initializedUser.lastName).toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('lastName', 'default');
  });

  it('should override controller options with action transformResponse option', async () => {
    const response = await fetch(`${server.url}/transformResponseOnly`, jsonRequest(user));
    expect(initializedUser).not.toBeInstanceOf(UserModel);
    expect(initializedUser.lastName).not.toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('lastName');
  });
});
