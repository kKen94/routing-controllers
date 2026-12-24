import { ContentType, Get, getMetadataArgsStorage, HttpCode, JsonController } from '../../src';

describe('MetadataArgsStorage', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  // The library reads the response handlers of a whole class; this lookup by method stays for the code that reads the
  // storage itself, such as the decorators of other libraries.
  it('finds the response handlers of a method of a class', () => {
    @JsonController()
    class ItemController {
      @Get('/items')
      @HttpCode(201)
      @ContentType('application/vnd.items+json')
      list(): string {
        return 'items';
      }

      @Get('/other')
      @HttpCode(202)
      other(): string {
        return 'other';
      }
    }

    @JsonController()
    class ArchiveController {
      @Get('/archive')
      @HttpCode(203)
      list(): string {
        return 'archive';
      }
    }

    const handlers = getMetadataArgsStorage().filterResponseHandlersWithTargetAndMethod(ItemController, 'list');

    expect(handlers.map(({ type, value }) => [type, value])).toEqual([
      ['content-type', 'application/vnd.items+json'],
      ['success-code', 201],
    ]);
    expect(
      getMetadataArgsStorage()
        .filterResponseHandlersWithTargetAndMethod(ArchiveController, 'list')
        .map(({ value }) => value),
    ).toEqual([203]);
  });
});
