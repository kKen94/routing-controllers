import { Controller } from '../../../../src/decorators/controller.decorator';
import { Get } from '../../../../src/decorators/get.decorator';

@Controller()
export class VideoController {
  @Get('/videos')
  getAll() {
    return 'Hello videos';
  }
}
