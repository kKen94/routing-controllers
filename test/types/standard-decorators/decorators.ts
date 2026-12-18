// Without experimentalDecorators, TypeScript applies standard decorators, which give no parameter types: the method and
// parameter decorators of the library fail to compile, so the project finds out before it runs.
import { Authorized, Get, JsonController, QueryParam, UseBefore } from '../../../src/index.js';
import { OpenAPI, ResponseSchema } from '../../../src/openapi/index.js';

// A class decorator compiles in both modes; the library throws when the class is defined, with the settings to use.
@JsonController('/standard')
export class StandardController {
  // @ts-expect-error: route decorators need experimentalDecorators.
  @Get('/')
  list(): string[] {
    return [];
  }

  // @ts-expect-error: class or method decorators on a method need experimentalDecorators.
  @Authorized('admin')
  remove(): void {}

  // @ts-expect-error: class or method decorators on a method need experimentalDecorators.
  @UseBefore(() => undefined)
  update(): void {}

  // @ts-expect-error: the decorators of the openapi entry on a method need experimentalDecorators too.
  @OpenAPI({ summary: 'Standard' })
  describe(): void {}

  // @ts-expect-error: the decorators of the openapi entry on a method need experimentalDecorators too.
  @ResponseSchema(String)
  respond(): void {}

  search(
    // @ts-expect-error: parameter decorators exist only with experimentalDecorators.
    @QueryParam('q') q: string,
  ): string {
    return q;
  }
}
