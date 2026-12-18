import { ExpressMiddlewareInterface } from '../../../../src/express/interfaces/express-middleware.interface';
import { defaultFakeService } from '../fake-service';
import { Middleware } from '../../../../src/decorators/middleware.decorator';

@Middleware({ type: 'before' })
export class FileMiddleware implements ExpressMiddlewareInterface {
  use(context: any, next?: (err?: any) => Promise<any>): Promise<any> {
    defaultFakeService.fileMiddleware();
    return next();
  }
}
