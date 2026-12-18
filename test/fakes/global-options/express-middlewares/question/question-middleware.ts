import { ExpressMiddlewareInterface } from '../../../../../src/express/interfaces/express-middleware.interface';
import { defaultFakeService } from '../../fake-service';
import { Middleware } from '../../../../../src/decorators/middleware.decorator';

@Middleware({ type: 'before' })
export class QuestionMiddleware implements ExpressMiddlewareInterface {
  use(request: any, response: any, next?: (err?: any) => any): any {
    defaultFakeService.questionMiddleware();
    return next();
  }
}
