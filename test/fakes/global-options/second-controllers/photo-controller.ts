import { Controller } from '../../../../src/decorators/controller.decorator';
import { Get } from '../../../../src/decorators/get.decorator';

@Controller()
export class PhotoController {
  @Get('/photos')
  getAll() {
    return 'Hello photos';
  }
}
