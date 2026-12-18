import { ExpressErrorMiddlewareInterface } from '../../../../../src/express/interfaces/express-error-middleware.interface';
import { defaultFakeService } from '../../fake-service';
import { Middleware } from '../../../../../src/decorators/middleware.decorator';

@Middleware({ type: 'after' })
export class QuestionErrorHandler implements ExpressErrorMiddlewareInterface {
  error(error: any, request: any, response: any, next?: (err?: any) => any): any {
    defaultFakeService.questionErrorMiddleware();
    next(error);
  }
}
