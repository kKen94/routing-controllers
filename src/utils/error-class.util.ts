import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { nameSharedClass } from './shared-class.util.js';

/**
 * Names an error class of the library. The name goes on the prototype, so that it shows in stacks and logs without
 * becoming an own property of each error, and stays writable, so that a subclass can name itself. The class is also
 * marked for the other build of the library, whose instanceof then recognizes its errors.
 */
export function nameErrorClass(cls: AnyClass, name: string): void {
  Object.defineProperty(cls.prototype, 'name', { value: name, writable: true, configurable: true });
  nameSharedClass(cls, name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase());
}
