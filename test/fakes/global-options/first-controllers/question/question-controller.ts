import { JsonController } from '../../../../../src/decorators/json-controller.decorator';
import { Get } from '../../../../../src/decorators/get.decorator';

@JsonController()
export class QuestionController {
  @Get('/questions')
  getAll() {
    return [
      {
        id: 1,
        title: '#1',
      },
      {
        id: 2,
        title: '#2',
      },
    ];
  }
}
