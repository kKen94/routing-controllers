import type { Context, Next } from 'koa';
import type { KoaMiddlewareInterface } from '../../../../src/koa/interfaces/koa-middleware.interface';
import { defaultFakeService } from '../fake-service';
import { Middleware } from '../../../../src/decorators/middleware.decorator';

@Middleware({ type: 'before' })
export class VideoMiddleware implements KoaMiddlewareInterface {
  use(_context: Context, next: Next): Promise<unknown> {
    defaultFakeService.videoMiddleware();
    return next();
  }
}
