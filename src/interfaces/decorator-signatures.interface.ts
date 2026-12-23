import type { AnyClass } from './class-constructor.type.js';

/**
 * The decorators that apply to a controller class or to one of its actions: `@Authorized`, `@UseBefore`, `@UseAfter`
 * and `@UseInterceptor`. TypeScript rejects them on properties and parameters, and on methods when
 * `experimentalDecorators` is off.
 */
export interface ClassOrMethodDecorator {
  (target: AnyClass): void;
  (target: object, propertyKey: string | symbol, descriptor: PropertyDescriptor): void;
}

/**
 * The decorators of action parameters, such as `@Body()` and `@QueryParam()`. Parameter decorators exist only with
 * `experimentalDecorators`; TypeScript rejects these on classes, methods and properties, and with `strictNullChecks`
 * on constructor parameters too.
 */
export type ParamDecorator = (target: object, propertyKey: string | symbol, parameterIndex: number) => void;
